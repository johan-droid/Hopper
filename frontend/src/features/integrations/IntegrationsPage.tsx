import React from 'react';
import { useHealthQuery, useOrganizationsQuery, useTelemetryOverviewQuery } from '../../api/hooks';
import { useSession } from '../auth/useSession';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  Badge,
  Card,
  CardHeader,
  ErrorState,
  InlineNotice,
  PageHeader,
  Skeleton,
  StatusDot,
} from '../../components/ui/primitives';
import { formatNumber } from '../../lib/format';
import { CircleDashed, Sparkles, CreditCard, Database } from 'lucide-react';
import { GithubIcon } from '../../components/ui/primitives';
import { ContextualHelp } from '../onboarding/ContextualHelp';
import { ContextualGuideBanner } from '../onboarding/ContextualGuideBanner';
import { CONTEXTUAL_HELP_COPY, GUIDANCE_IDS } from '../onboarding/tourDefinitions';

type IntegrationState = 'verified' | 'unverified' | 'unavailable';

const STATE_BADGE: Record<IntegrationState, { tone: 'success' | 'warning' | 'neutral'; label: string }> = {
  verified: { tone: 'success', label: 'Verified from this browser' },
  unverified: { tone: 'warning', label: 'Configured server-side' },
  unavailable: { tone: 'neutral', label: 'Not configured' },
};

const IntegrationsPage: React.FC = () => {
  const { data: health, isLoading, isError, refetch } = useHealthQuery();
  const { status } = useSession();
  const { workspaceId } = useWorkspace();
  const telemetryQuery = useTelemetryOverviewQuery(workspaceId);
  const orgsQuery = useOrganizationsQuery(workspaceId);
  const telemetry = telemetryQuery.data;
  const orgCount = orgsQuery.data?.organizations.length;

  const dependency = (key: 'database' | 'coordination' | 'queue') => health?.dependencies?.[key];
  const queueDependency = dependency('queue');

  const rows: Array<{
    name: string;
    purpose: string;
    icon: React.ComponentType<{ className?: string }>;
    state: IntegrationState;
    detail: string;
  }> = [
    {
      name: 'GitHub Authentication',
      purpose: 'OAuth 2.0 Web Application Flow & Personal Access Token verification',
      icon: GithubIcon,
      state: status === 'authenticated' ? 'verified' : 'unverified',
      detail:
        status === 'authenticated'
          ? 'A live verified GitHub session is active in this browser.'
          : 'Sign in with GitHub or a Personal Access Token to complete authentication.',
    },
    {
      name: 'Supabase PostgreSQL',
      purpose: 'Tenant data, signatures, diagnoses, queue outbox',
      icon: Database,
      state: dependency('database')?.isHealthy ? 'verified' : isError ? 'unavailable' : 'unverified',
      detail: dependency('database')?.isHealthy
        ? `Responding${dependency('database')?.latencyMs !== undefined ? ` in ${dependency('database')?.latencyMs} ms` : ''}. ${
            dependency('database')?.hasPgvector === false ? 'pgvector is not installed.' : 'pgvector available.'
          }`
        : 'Health has not confirmed the database yet.',
    },
    {
      name: 'Durable Outbox & Queues',
      purpose: 'PostgreSQL outbox and push delivery of workflow events',
      icon: Sparkles,
      state: dependency('queue')?.isHealthy ? 'verified' : 'unverified',
      detail: telemetry
        ? `Pending: ${formatNumber(telemetry.queue.pending)}, Processing: ${formatNumber(telemetry.queue.processing)}, Completed: ${formatNumber(telemetry.queue.completed)}, Dead letters: ${formatNumber(telemetry.queue.deadLetters)}.`
        : queueDependency?.isHealthy
          ? `Transport ${queueDependency.backend ?? 'postgres'}, ${
              queueDependency.pending !== undefined
                ? `${formatNumber(queueDependency.pending)} pending`
                : 'pending count not reported by health'
            }`
          : 'Queue health is reported by the API; delivery requires the queue consumer on the deployed worker.',
    },
    {
      name: 'AI Gateway (Groq + NVIDIA NIM)',
      purpose: 'Provider-independent AI inference with failover, circuit breakers, and quota accounting',
      icon: Sparkles,
      state: telemetry && telemetry.aiGateway.totalRequests > 0 ? 'verified' : 'unverified',
      detail: telemetry
        ? `7d requests: ${formatNumber(telemetry.aiGateway.totalRequests)} (${formatNumber(telemetry.aiGateway.successCount)} ok, avg ${telemetry.aiGateway.avgLatencyMs} ms). Circuit breakers: ${
            telemetry.aiGateway.circuitBreakers.length > 0
              ? telemetry.aiGateway.circuitBreakers.map((cb) => `${cb.providerId}=${cb.state}`).join(', ')
              : 'closed / idle'
          }.`
        : 'Server-side only. Provider keys never reach the browser; availability is confirmed from persisted gateway telemetry.',
    },
    {
      name: 'GitHub App',
      purpose: 'Webhook ingress, installation tokens, PR comments',
      icon: GithubIcon,
      state: orgsQuery.isLoading ? 'unverified' : orgCount && orgCount > 0 ? 'verified' : orgsQuery.isError ? 'unavailable' : 'unverified',
      detail: orgsQuery.isLoading
        ? 'Loading linked GitHub organizations…'
        : orgCount && orgCount > 0
          ? `${orgCount} linked GitHub ${orgCount === 1 ? 'organization' : 'organizations'} synced in this workspace.`
          : orgsQuery.isError
            ? 'Organization inventory could not be loaded, so GitHub App installation status is unavailable.'
            : 'No linked GitHub organizations synced yet. Credentials are server-side only; confirm delivery in the GitHub App’s Recent Deliveries.',
    },
    {
      name: 'Stripe',
      purpose: 'Subscription checkout and billing webhooks',
      icon: CreditCard,
      state: 'unverified',
      detail:
        'Billing keys are server-side. Checkout requests run through /api/billing/checkout with server-verified Stripe configuration.',
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Connections"
        title="Integrations"
        description="Service status as reported by the API. Anything the browser cannot verify is labelled as such: no integration is shown as connected on assumption."
      />

      <ContextualGuideBanner
        guidanceId={GUIDANCE_IDS.guideIntegrations}
        title="How integrations verify status"
        body="Browser-checked signals show Verified from this browser, while private keys and AI provider secrets stay strictly server-side and never leave the API."
      />

      <Card data-tour="api-runtime-health">
        <CardHeader
          title="API runtime"
          description={
            health
              ? `${health.service ?? 'Hopper API'} v${health.version ?? '—'} · ${
                  health.environment ?? 'unknown environment'
                } · ${health.region ?? 'region not reported'}`
              : 'Waiting for the health endpoint.'
          }
          actions={
            isLoading ? (
              <Skeleton className="h-5 w-20" />
            ) : (
              <Badge tone={health?.status === 'healthy' ? 'success' : isError ? 'danger' : 'warning'}>
                <StatusDot tone={health?.status === 'healthy' ? 'success' : isError ? 'danger' : 'warning'} />
                {health?.status ?? 'unreachable'}
              </Badge>
            )
          }
        />
        {isError ? (
          <div className="px-5 pb-5">
            <ErrorState
              title="Health check failed"
              message="The API did not answer. The dashboard may be running against an unavailable backend."
              onRetry={() => void refetch()}
            />
          </div>
        ) : (
          <dl className="grid gap-3 px-5 pb-5 sm:grid-cols-3">
            {(['database', 'coordination', 'queue'] as const).map((key) => {
              const value = dependency(key);
              return (
                <div key={key} className="rounded-md border border-hairline px-3 py-2.5">
                  <dt className="flex items-center gap-1.5 text-xs font-medium capitalize text-ink-secondary">
                    <StatusDot tone={value?.isHealthy ? 'success' : 'warning'} />
                    {key}
                  </dt>
                  <dd className="mt-1 text-xs text-ink-secondary">
                    {isLoading
                      ? 'Checking…'
                      : value?.isHealthy
                        ? `Healthy${value.latencyMs !== undefined ? ` · ${value.latencyMs} ms` : ''}`
                        : 'Not reported as healthy'}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </Card>

      <Card className="mt-4" data-tour="connected-services">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-1.5">
              Connected services
              <ContextualHelp
                title={CONTEXTUAL_HELP_COPY.aiProvider.title}
                body={CONTEXTUAL_HELP_COPY.aiProvider.body}
              />
            </span>
          }
          description="What each integration is responsible for."
        />
        <ul className="divide-y divide-hairline">
          {rows.map(({ name, purpose, icon: Icon, state, detail }) => (
            <li key={name} className="flex flex-wrap items-start gap-3 px-5 py-3.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-inset">
                <Icon className="h-3.5 w-3.5 text-ink-secondary" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-medium text-ink">{name}</p>
                  <Badge tone={STATE_BADGE[state].tone}>
                    {state === 'unavailable' ? <CircleDashed className="h-3 w-3" aria-hidden /> : null}
                    {STATE_BADGE[state].label}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-ink-muted">{purpose}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">{detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <div className="mt-4">
        <InlineNotice tone="neutral" title="Why some states say “configured server-side”">
          Provider credentials are deliberately never exposed to the browser. The honest maximum this
          page can verify is the API's own health report; the rest must be confirmed from the provider's
          delivery log.
        </InlineNotice>
      </div>
    </>
  );
};

export default IntegrationsPage;
