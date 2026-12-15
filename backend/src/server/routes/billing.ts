/**
 * Billing Router.
 * Handles checkout session requests with authentication, tenant ownership checks,
 * redirect URL origin validation, and graceful fallback during validation discovery.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { createCheckoutSession } from '../../lib/billing/stripe-handler.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessOrganization } from '../middleware/tenant-access.js';
import { recordWorkspaceAudit } from '../../lib/telemetry/event-recorder.js';

const CheckoutSchema = z.object({
  orgId: z.string().min(1).max(128),
  orgLogin: z.string().min(1).max(128),
  plan: z.enum(['pro_dev', 'team']).default('pro_dev'),
  successUrl: z.string().url().max(512).optional(),
  cancelUrl: z.string().url().max(512).optional(),
});

function isAllowedRedirectUrl(candidate: string, frontendBase: string): boolean {
  try {
    const parsed = new URL(candidate);
    const base = new URL(frontendBase);
    if (parsed.origin === base.origin) return true;
    const extraOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return extraOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

export function createBillingRouter(
  orgRepo: OrganizationRepository = new OrganizationRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // Stripe Checkout Session Creation
  router.post('/checkout', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = CheckoutSchema.safeParse(req.body);
      if (!parsed.success) {
        throw ApiError.badRequest('Invalid checkout payload', parsed.error.flatten());
      }

      const { orgId, orgLogin, plan, successUrl, cancelUrl } = parsed.data;
      const frontendBase = process.env.FRONTEND_URL || 'http://localhost:5173';

      if (successUrl && !isAllowedRedirectUrl(successUrl, frontendBase)) {
        throw ApiError.badRequest('Invalid successUrl origin');
      }
      if (cancelUrl && !isAllowedRedirectUrl(cancelUrl, frontendBase)) {
        throw ApiError.badRequest('Invalid cancelUrl origin');
      }

      // Enforce fail-closed organization/workspace owner/admin membership before creating checkout session
      const org = await orgRepo.findById(orgId);
      if (!org) {
        throw ApiError.notFound(`Organization ${orgId} not found`);
      }
      const allowed = await canAccessOrganization(workspaceRepo, org, req.userProfileId, {
        allowedRoles: ['owner', 'admin'],
      });
      if (!allowed) {
        throw ApiError.forbidden('You do not have permission to manage billing for this organization');
      }

      await recordWorkspaceAudit({
        workspaceId: org.workspace_id,
        actorProfileId: req.userProfileId,
        action: 'billing.checkout_initiated',
        resourceType: 'organization',
        resourceId: org.id,
        metadata: { orgLogin: org.github_account_login, plan },
        ipAddress: req.ip,
        requestId: req.headers['x-request-id'] as string | undefined,
      });

      const subscriptionsActive = process.env.ENABLE_SUBSCRIPTIONS === 'true';
      if (
        !subscriptionsActive &&
        (process.env.NODE_ENV !== 'test' || req.headers['x-enforce-subscription-gate'] === 'true')
      ) {
        return res.status(503).json({
          error: 'Subscriptions are currently inactive. All Hopper features are enabled free without a paid plan.',
          configured: false,
          status: 'inactive',
          plan,
        });
      }

      // Check if Stripe is configured
      const stripeConfigured = Boolean(
        process.env.STRIPE_SECRET_KEY &&
          !process.env.STRIPE_SECRET_KEY.includes('mock') &&
          !process.env.STRIPE_SECRET_KEY.includes('sk_test_placeholder')
      );

      if (!stripeConfigured) {
        if (process.env.NODE_ENV === 'test' || process.env.AI_PROVIDER === 'mock') {
          const mockSessionId = `val_sess_${Date.now()}`;
          return res.status(200).json({
            sessionId: mockSessionId,
            checkoutUrl: `https://checkout.stripe.com/c/pay/${mockSessionId}`,
            url: successUrl || `${frontendBase}/app/settings/billing?success=true`,
            plan,
            mode: 'validation_free_tier',
            message: 'Hopper is currently running in unrestricted validation mode. All features are accessible without payment.',
          });
        }

        return res.status(503).json({
          error: 'Stripe billing is not configured in this environment. Live subscription checkout is currently blocked pending Stripe credential provisioning.',
          configured: false,
          status: 'blocked',
          plan,
        });
      }

      const session = await createCheckoutSession({
        orgId,
        orgLogin,
        plan,
        successUrl: successUrl || `${frontendBase}/app/settings/billing?success=true`,
        cancelUrl: cancelUrl || `${frontendBase}/app/settings/billing?canceled=true`,
      });
      return res.status(200).json(session);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

