/**
 * Hopper Express Application Factory.
 *
 * Pure application construction with no process-level side effects. This module
 * is imported by:
 *   - `src/server/index.ts`      (local HTTP server, and the container entry)
 *   - integration tests          (supertest-style in-process execution)
 *
 * There is no unconditional `process.exit()` here: missing configuration
 * throws, so a serverless cold start fails one request instead of killing the
 * whole function instance.
 */

import express, { Request, Response, NextFunction } from 'express';
import { checkCoordinationHealth } from '../queue/coordination.js';
import { checkQueueHealth } from '../queue/consumer.js';
import { checkDatabaseHealth } from '../db/client.js';
import { OrganizationRepository } from '../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../db/repositories/workflow-failure.repository.js';
import { DiagnosticReportRepository } from '../db/repositories/diagnostic-report.repository.js';
import { WorkspaceRepository } from '../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../db/repositories/user-profile.repository.js';
import { securityHeadersMiddleware } from './middleware/security.js';
import { compressionMiddleware } from './middleware/compression.js';
import { tracingMiddleware, getTraceContext } from './middleware/tracing.js';
import { apiTimeoutMiddleware } from './middleware/request-timeout.js';
import {
  sanitizePrototypeMiddleware,
  csrfOriginProtectionMiddleware,
  normalizeOrigin,
  parseAllowedOriginsEnv,
} from './middleware/request-hardening.js';
import { ApiError, errorHandlerMiddleware } from './middleware/error-handler.js';
import { DEFAULT_DEV_JWT_SECRET } from './middleware/auth.js';
import { checkTenantRateLimit } from '../queue/coordination.js';
import { createWebhooksRouter } from './routes/webhooks.js';
import { createDiagnoseRouter } from './routes/diagnose.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createSignaturesRouter } from './routes/signatures.js';
import { createRepositoriesRouter } from './routes/repositories.js';
import { createWorkspaceRouter } from './routes/workspaces.js';
import { createUserRouter } from './routes/users.js';
import { createAuthRouter } from './routes/auth.js';
import { createCronRouter } from './routes/cron.js';
import { createOnboardingRouter } from './routes/onboarding.js';
import { createFailuresRouter } from './routes/failures.js';
import { createOrganizationsRouter } from './routes/organizations.js';
import { createTelemetryRouter } from './routes/telemetry.js';
import { createFeedbackRouter } from './routes/feedback.js';
import { createSecurityReportsRouter } from './routes/security-reports.js';
import { createAdminFeedbackRouter } from './routes/admin-feedback.js';
import { createAdminSecurityReportsRouter } from './routes/admin-security-reports.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createMetricsRouter } from './routes/metrics.js';
import { incrementInFlight, recordHttpRequest } from '../lib/observability/http-metrics.js';
import { OnboardingRepository } from '../db/repositories/onboarding.repository.js';
import { FeedbackRepository } from '../db/repositories/feedback.repository.js';
import { SecurityReportRepository } from '../db/repositories/security-report.repository.js';
import { NotificationsRepository } from '../db/repositories/notifications.repository.js';

export interface RuntimeConfig {
  isProduction: boolean;
  isTest: boolean;
  aiProvider: string;
  allowedOrigins: string[];
  warnings: string[];
  requestBodyLimit: string;
}

const MANDATORY_PRODUCTION_ENV = [
  // Pooled hopper_app URL for runtime queries. DIRECT_URL is reserved for CLI migrations.
  'DATABASE_URL',
  'GITHUB_APP_WEBHOOK_SECRET',
  // Server-side envelope encryption for staged GitHub tokens. Without it the
  // OAuth login would issue a session whose initial repository sync can never
  // use a credential, so production refuses to boot instead of degrading.
  'HOPPER_ENCRYPTION_KEY',
  // The OAuth callback redirects browsers here; unset means a login dead-end on
  // the API host instead of the product UI.
  'FRONTEND_URL',
];

/**
 * Validate the runtime environment without terminating the process.
 * In production a missing mandatory variable throws so the deployment fails
 * loudly instead of serving traffic with degraded security.
 */
export function validateRuntimeConfig(): RuntimeConfig {
  const isProduction = process.env.NODE_ENV === 'production';
  const isTest = process.env.NODE_ENV === 'test';
  const warnings: string[] = [];
  const requestBodyLimit = process.env.MAX_REQUEST_BODY?.trim() || '1mb';
  const bodyLimitMatch = /^(\d+(?:\.\d+)?)(b|kb|mb)?$/i.exec(requestBodyLimit);
  if (!bodyLimitMatch) {
    throw new Error('[Hopper] MAX_REQUEST_BODY must be a byte size (for example 1mb)');
  }
  const bodyUnit = (bodyLimitMatch[2] || 'b').toLowerCase();
  const bodyUnitMultiplier = bodyUnit === 'mb' ? 1024 * 1024 : bodyUnit === 'kb' ? 1024 : 1;
  const bodyLimitBytes = Number(bodyLimitMatch[1]) * bodyUnitMultiplier;
  if (!Number.isFinite(bodyLimitBytes) || bodyLimitBytes <= 0 || bodyLimitBytes > 10 * 1024 * 1024) {
    throw new Error('[Hopper] MAX_REQUEST_BODY must be greater than 0 and no more than 10mb');
  }

  if (isProduction) {
    for (const key of MANDATORY_PRODUCTION_ENV) {
      if (!process.env[key]) {
        throw new Error(`[Hopper] Missing mandatory environment variable: ${key}`);
      }
    }
    if (!process.env.GITHUB_APP_PRIVATE_KEY?.trim()) {
      throw new Error('[Hopper] Missing mandatory environment variable: GITHUB_APP_PRIVATE_KEY');
    }
    if (!process.env.JWT_SECRET && !process.env.SUPABASE_JWT_SECRET && !process.env.SUPABASE_JWT_PUBLIC_KEY) {
      throw new Error(
        '[Hopper] JWT verification requires JWT_SECRET, SUPABASE_JWT_SECRET, or SUPABASE_JWT_PUBLIC_KEY in production'
      );
    }
    if (
      (process.env.JWT_SECRET === DEFAULT_DEV_JWT_SECRET ||
        process.env.SUPABASE_JWT_SECRET === DEFAULT_DEV_JWT_SECRET) &&
      !process.env.SUPABASE_JWT_PUBLIC_KEY
    ) {
      throw new Error(
        '[Hopper] JWT_SECRET / SUPABASE_JWT_SECRET must not use the committed development default in production'
      );
    }
    const parsedProdOrigins = parseAllowedOriginsEnv(process.env.CORS_ALLOWED_ORIGINS, {
      rejectWildcard: true,
      strict: true,
    });
    if (parsedProdOrigins.length === 0) {
      throw new Error(
        '[Hopper] CORS_ALLOWED_ORIGINS must be configured in production (wildcard CORS is refused)'
      );
    }
    const compromisedRuntimePassword = Buffer.from(
      'aG9wcGVyX2FwcF9zZWN1cmVfcnVudGltZV9wYXNzd29yZA==',
      'base64'
    ).toString('utf8');
    if (process.env.DATABASE_URL?.includes(compromisedRuntimePassword)) {
      throw new Error(
        '[Hopper] DATABASE_URL uses the retired default hopper_app credential (SEC-003); rotate hopper_app out-of-band before running in production.'
      );
    }
  }

  const explicitAiProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const supportedAiProviders = ['mock', 'groq', 'nvidia-nim', 'anthropic', 'openai'] as const;
  if (explicitAiProvider && !supportedAiProviders.includes(explicitAiProvider as (typeof supportedAiProviders)[number])) {
    throw new Error(`[Hopper] Unsupported AI provider: ${explicitAiProvider}`);
  }

  // Provider keys are server-side only. At least one valid provider key must be
  // configured in production when AI is enabled; a missing key for the selected
  // primary provider is survivable because the gateway fails over to any other
  // configured provider before falling back to deterministic diagnosis.
  const providerKeyIsValid = (value?: string) =>
    Boolean(value && !value.includes('mock') && !value.includes('placeholder'));
  const configuredProviders = supportedAiProviders.filter((provider) => {
    if (provider === 'mock') return false;
    if (provider === 'groq') return providerKeyIsValid(process.env.GROQ_API_KEY);
    if (provider === 'nvidia-nim') return providerKeyIsValid(process.env.NVIDIA_NIM_API_KEY);
    if (provider === 'anthropic') return providerKeyIsValid(process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY);
    return providerKeyIsValid(process.env.OPENAI_API_KEY || process.env.AI_API_KEY);
  });

  const aiProvider = explicitAiProvider || (isProduction ? configuredProviders[0] || 'mock' : 'mock');

  // Production must never present deterministic/mock output as a live AI
  // diagnosis. Deterministic fallback may still occur at runtime after a
  // configured provider fails, but it cannot be selected as the provider.
  if (isProduction && aiProvider === 'mock') {
    if (!explicitAiProvider && configuredProviders.length === 0) {
      throw new Error(
        '[Hopper] AI is enabled but no valid provider key found (GROQ_API_KEY, NVIDIA_NIM_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY)'
      );
    }
    throw new Error(
      '[Hopper] AI_PROVIDER=mock is not permitted in production; configure a live provider (groq, nvidia-nim, anthropic, openai).'
    );
  }

  if (!explicitAiProvider && isProduction && configuredProviders.length > 0) {
    warnings.push(`AI_PROVIDER unset in production; defaulted to configured provider "${aiProvider}".`);
  }

  if (aiProvider !== 'mock' && isProduction && configuredProviders.length === 0) {
    throw new Error(
      '[Hopper] AI is enabled but no valid provider key found (GROQ_API_KEY, NVIDIA_NIM_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY)'
    );
  }
  if (aiProvider !== 'mock' && configuredProviders.length > 0 && !configuredProviders.includes(aiProvider as (typeof supportedAiProviders)[number])) {
    warnings.push(
      `AI provider "${aiProvider}" has no valid API key; the gateway will fail over to: ${configuredProviders.join(', ')}.`
    );
  }

  const allowedOrigins = parseAllowedOriginsEnv(process.env.CORS_ALLOWED_ORIGINS, {
    rejectWildcard: isProduction,
    strict: isProduction,
  });

  return { isProduction, isTest, aiProvider, allowedOrigins, warnings, requestBodyLimit };
}

export interface CreateAppOptions {
  /**
   * Normalise the path Vercel rewrites to (`/api/index` -> `/api`) so the same
   * Express router table serves both local and serverless invocations.
   */
  serverless?: boolean;
}

export function createApp(options: CreateAppOptions = {}) {
  const config = validateRuntimeConfig();
  const app = express();

  // Vercel terminates TLS upstream.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  if (options.serverless) {
    app.use((req: Request, _res: Response, next: NextFunction) => {
      if (/^\/api\/index(?:\/|\?|$)/.test(req.url)) {
        req.url = req.url.slice('/api/index'.length) || '/';
        if (!req.url.startsWith('/api')) req.url = `/api${req.url}`;
      }
      next();
    });
  }

  app.use(securityHeadersMiddleware);
  app.use(tracingMiddleware);
  app.use(compressionMiddleware());

  // CORS: strict allowlist in production, localhost-friendly elsewhere.
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Echoing a caller-supplied request id verbatim would let a client inject
    // arbitrary correlation values (or a header-injection payload) into logs and
    // responses, so only a bounded, structured value is honoured.
    const incomingRequestId = req.headers['x-request-id'];
    const requestId =
      typeof incomingRequestId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(incomingRequestId)
        ? incomingRequestId
        : `hopper-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    req.headers['x-request-id'] = requestId;
    res.setHeader('x-request-id', requestId);

    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const normalizedOrigin = rawOrigin ? normalizeOrigin(rawOrigin) : null;
    if (rawOrigin) {
      res.append('Vary', 'Origin');
    }
    const allowed =
      !!normalizedOrigin &&
      (config.allowedOrigins.includes(normalizedOrigin) ||
        (!config.isProduction &&
          /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)));

    if (allowed && normalizedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE, OPTIONS'
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Accept, traceparent, x-hopper-org, x-workspace-id, x-request-id, x-github-event, x-github-delivery, x-hub-signature-256'
      );
      res.setHeader('Access-Control-Expose-Headers', 'x-request-id, traceparent');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Max-Age', '600');
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Structured access log (path only, no query/PII) and bounded HTTP metrics.
  // Skipped in tests to keep assertion output readable.
  app.use((req: Request, res: Response, next: NextFunction) => {
    incrementInFlight(1);
    const startedAt = process.hrtime.bigint();
    const trace = getTraceContext(req);
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      incrementInFlight(-1);
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      recordHttpRequest(res.statusCode, durationMs);
      if (!config.isTest) {
        const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
        console.log(
          JSON.stringify({
            level,
            event: 'http_request',
            requestId: res.getHeader('x-request-id') ?? null,
            traceId: trace?.traceId ?? null,
            spanId: trace?.spanId ?? null,
            parentSpanId: trace?.parentSpanId ?? null,
            method: req.method,
            path: req.path,
            status: res.statusCode,
            durationMs: Math.round(durationMs * 100) / 100,
          })
        );
      }
    };
    res.on('finish', finalize);
    res.on('close', finalize);
    next();
  });

  app.use(apiTimeoutMiddleware());

  // Bounded request bodies; the raw buffer is retained for HMAC verification.
  // Attachment upload endpoints apply their own auth-gated 3 MB parser so 2 MB base64 images are accepted cleanly.
  const globalJsonParser = express.json({
    limit: config.requestBodyLimit,
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.method === 'POST' &&
      /^\/api\/(feedback|security-reports)\/[^/]+\/attachments\/?$/.test(req.path)
    ) {
      return next();
    }
    return globalJsonParser(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: '256kb' }));
  app.use(sanitizePrototypeMiddleware);
  app.use(csrfOriginProtectionMiddleware);

  // Apply a shared per-client budget to every API mutation. Signed GitHub
  // webhooks use their tenant-aware limiter; cron has its own shared secret;
  // auth mutation routes listed below enforce their own stricter limiter
  // (avoiding a duplicate DB round trip on every login/logout request).
  const AUTH_ROUTES_WITH_DEDICATED_LIMIT = new Set([
    '/api/auth/logout',
    '/api/auth/sync',
    '/api/auth/dev-login',
    '/api/auth/supabase/sync',
    '/api/auth/github/token',
  ]);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (
      config.isTest && req.headers['x-enforce-rate-limit'] !== 'true'
    ) return next();
    if (
      !req.path.startsWith('/api/') ||
      !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ||
      req.path.startsWith('/api/webhooks/') ||
      req.path.startsWith('/api/cron/') ||
      AUTH_ROUTES_WITH_DEDICATED_LIMIT.has(req.path.replace(/\/$/, ''))
    ) return next();

    void checkTenantRateLimit(`api-mutation:${req.ip || 'unknown'}`, 180, 60)
      .then(({ allowed }) => {
        if (!allowed) {
          next(new ApiError(429, 'RATE_LIMIT_EXCEEDED', 'Too many changes in a short period. Please retry shortly.'));
          return;
        }
        next();
      })
      .catch(() => next(new ApiError(503, 'RATE_LIMIT_UNAVAILABLE', 'Request protection is temporarily unavailable. Please retry shortly.')));
  });

  // Repositories are stateless wrappers over the shared pool.
  const orgRepo = new OrganizationRepository();
  const repoRepo = new RepositoryRepository();
  const failureSigRepo = new FailureSignatureRepository();
  const workflowFailureRepo = new WorkflowFailureRepository();
  const diagnosticReportRepo = new DiagnosticReportRepository();
  const workspaceRepo = new WorkspaceRepository();
  const userProfileRepo = new UserProfileRepository();
  const onboardingRepo = new OnboardingRepository();
  const feedbackRepo = new FeedbackRepository();
  const secReportRepo = new SecurityReportRepository();
  const notifRepo = new NotificationsRepository();

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------
  let cachedHealth: { payload: any; timestamp: number } | null = null;
  const HEALTH_CACHE_TTL_MS = 5_000;

  app.get('/api/health', async (_req: Request, res: Response) => {
    const now = Date.now();
    if (
      cachedHealth &&
      cachedHealth.payload.status === 'healthy' &&
      now - cachedHealth.timestamp < HEALTH_CACHE_TTL_MS &&
      process.env.NODE_ENV !== 'test'
    ) {
      res.setHeader('Cache-Control', 'public, max-age=5, s-maxage=5');
      res.json(cachedHealth.payload);
      return;
    }

    const [dbHealth, coordination, queue] = await Promise.all([
      checkDatabaseHealth(),
      checkCoordinationHealth(),
      checkQueueHealth(),
    ]);

    const isOverallHealthy = dbHealth.isHealthy && coordination.isHealthy && queue.isHealthy;

    const payload = {
      status: isOverallHealthy ? 'healthy' : 'degraded',
      service: 'Hopper CI Failure Diagnosis Engine',
      version: '1.0.0',
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      region: process.env.VERCEL_REGION || null,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      dependencies: {
        database: {
          ...dbHealth,
          status: dbHealth.isHealthy ? 'healthy' : 'degraded',
        },
        coordination: {
          ...coordination,
          status: coordination.isHealthy ? 'healthy' : 'degraded',
        },
        queue: {
          ...queue,
          status: queue.isHealthy ? 'healthy' : 'degraded',
        },
      },
    };

    if (isOverallHealthy) {
      cachedHealth = { payload, timestamp: now };
      res.setHeader('Cache-Control', 'public, max-age=5, s-maxage=5');
    } else {
      cachedHealth = null;
      res.setHeader('Cache-Control', 'no-store');
    }
    res.json(payload);
  });

  // ---------------------------------------------------------------------------
  // Routers
  // ---------------------------------------------------------------------------
  app.use('/api/auth', createAuthRouter(userProfileRepo, workspaceRepo, orgRepo, repoRepo));
  app.use('/api/cron', createCronRouter());
  app.use('/api/webhooks', createWebhooksRouter());
  app.use(
    '/api/diagnose',
    createDiagnoseRouter(diagnosticReportRepo, workspaceRepo, userProfileRepo)
  );
  app.use(
    '/api/dashboard',
    createDashboardRouter(
      orgRepo,
      repoRepo,
      failureSigRepo,
      workflowFailureRepo,
      userProfileRepo,
      workspaceRepo
    )
  );
  app.use(
    '/api/signatures',
    createSignaturesRouter(failureSigRepo, repoRepo, workspaceRepo, userProfileRepo, orgRepo)
  );
  app.use(
    '/api/repositories',
    createRepositoriesRouter(repoRepo, workflowFailureRepo, workspaceRepo, userProfileRepo, orgRepo)
  );
  app.use(
    '/api/workspaces',
    createWorkspaceRouter(workspaceRepo, userProfileRepo, orgRepo, repoRepo, workflowFailureRepo)
  );
  app.use('/api/user', createUserRouter(userProfileRepo, workspaceRepo));
  app.use('/api/onboarding', createOnboardingRouter(onboardingRepo, userProfileRepo, workspaceRepo));
  app.use(
    '/api/failures',
    createFailuresRouter(
      workflowFailureRepo,
      repoRepo,
      failureSigRepo,
      diagnosticReportRepo,
      workspaceRepo,
      userProfileRepo,
      orgRepo
    )
  );
  app.use('/api/organizations', createOrganizationsRouter(orgRepo, workspaceRepo, userProfileRepo));
  app.use('/api/telemetry', createTelemetryRouter(workspaceRepo, userProfileRepo));
  app.use('/api/feedback', createFeedbackRouter(feedbackRepo, notifRepo, workspaceRepo, userProfileRepo));
  app.use('/api/security-reports', createSecurityReportsRouter(secReportRepo, notifRepo, userProfileRepo));
  app.use('/api/admin/feedback', createAdminFeedbackRouter(feedbackRepo, notifRepo, userProfileRepo));
  app.use('/api/admin/security-reports', createAdminSecurityReportsRouter(secReportRepo, notifRepo, userProfileRepo));
  app.use('/api/notifications', createNotificationsRouter(notifRepo, userProfileRepo));
  app.use('/api/metrics', createMetricsRouter());

  // OAuth fallback: handle /auth redirects and forward to the authoritative callback
  app.get('/auth', (req: Request, res: Response) => {
    const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    res.redirect(`/api/auth/github/callback${queryString}`);
  });

  app.get('/', (req: Request, res: Response) => {
    const vercelOrigin = process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`
      : undefined;
    const frontendUrl = process.env.FRONTEND_URL || vercelOrigin || 'http://localhost:5173';
    // If opened directly in a browser (which includes text/html in the Accept header), redirect to the frontend landing page
    if (req.headers.accept?.includes('text/html')) {
      return res.redirect(frontendUrl);
    }
    res.json({
      service: 'Hopper CI Failure Diagnosis Engine API Gateway',
      version: '1.0.0',
      frontendUrl,
      health: '/api/health',
    });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API route not found' },
    });
  });

  app.use(errorHandlerMiddleware);

  return app;
}
