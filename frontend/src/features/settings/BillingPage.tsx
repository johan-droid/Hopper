import React, { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeader,
  Skeleton,
} from '../../components/ui/primitives';
import { useCheckoutMutation, useOrganizationsQuery } from '../../api/hooks';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { formatDate, formatNumber } from '../../lib/format';
import { Check, CreditCard } from 'lucide-react';

const SUBSCRIPTIONS_ACTIVE = process.env.NEXT_PUBLIC_ENABLE_SUBSCRIPTIONS === 'true';

const TIERS = [
  {
    id: 'free' as const,
    name: 'Free',
    price: '$0',
    runs: '30 runs / month',
    history: '24 hours',
    features: ['Failure ingestion', 'Deterministic diagnoses', 'Sticky PR comment'],
  },
  {
    id: 'pro_dev' as const,
    name: 'Pro Developer',
    price: '$9',
    runs: '250 runs / month',
    history: '30 days',
    features: ['Everything in Free', 'Live AI provider', 'Full flaky matrix'],
  },
  {
    id: 'team' as const,
    name: 'Small Team',
    price: '$29',
    runs: '1,000 runs / month',
    history: '90 days',
    features: ['Everything in Pro', 'Slack / Discord alerts', 'Auto-retry above 80% confidence'],
  },
];

const BillingPage: React.FC = () => {
  const { workspaceId, workspace } = useWorkspace();
  const orgsQuery = useOrganizationsQuery(workspaceId);
  const checkoutMutation = useCheckoutMutation();

  const organizations = orgsQuery.data?.organizations ?? [];
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const activeOrg =
    organizations.find((o) => o.id === selectedOrgId) ?? organizations[0] ?? null;

  const [checkoutNotice, setCheckoutNotice] = useState<{
    tone: 'success' | 'warning' | 'danger';
    title: string;
    detail: string;
  } | null>(null);

  const handleUpgrade = async (plan: 'pro_dev' | 'team') => {
    if (!activeOrg) return;
    setCheckoutNotice(null);

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const result = await checkoutMutation.mutateAsync({
        orgId: activeOrg.id,
        orgLogin: activeOrg.login,
        plan,
        successUrl: origin ? `${origin}/app/settings/billing?success=true` : undefined,
        cancelUrl: origin ? `${origin}/app/settings/billing?canceled=true` : undefined,
      });

      if (result.url && !result.mock && result.status !== 'blocked') {
        if (result.url.startsWith('https://checkout.stripe.com/')) {
          window.location.assign(result.url);
          return;
        }
      }

      if (result.checkoutUrl && !result.message) {
        window.location.assign(result.checkoutUrl);
        return;
      }

      setCheckoutNotice({
        tone: result.status === 'blocked' ? 'warning' : 'success',
        title: result.status === 'blocked' ? 'Checkout blocked server-side' : 'Checkout session created',
        detail: result.message || 'Server acknowledged checkout session.',
      });
    } catch (caught) {
      setCheckoutNotice({
        tone: 'warning',
        title: 'Live Stripe checkout unavailable',
        detail:
          caught instanceof Error
            ? caught.message
            : 'Checkout could not be started on this environment.',
      });
    }
  };

  const usagePct = activeOrg && activeOrg.monthly_run_limit > 0
    ? Math.min(100, Math.round((activeOrg.runs_used_this_period / activeOrg.monthly_run_limit) * 100))
    : 0;

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Billing & Usage"
        description="Organization plan, monthly diagnostic quota, and subscription availability."
      />

      {!SUBSCRIPTIONS_ACTIVE ? (
        <div className="mb-4">
          <InlineNotice tone="warning" title="Subscriptions are currently inactive">
            Paid tiers and Stripe checkout are disabled for now. All Hopper features are available free without subscription limits.
          </InlineNotice>
        </div>
      ) : null}

      {checkoutNotice ? (
        <div className="mb-4" role="status" aria-live="polite">
          <InlineNotice tone={checkoutNotice.tone} title={checkoutNotice.title}>
            {checkoutNotice.detail}
          </InlineNotice>
        </div>
      ) : null}

      <Card className="mb-4">
        <CardHeader
          title="Active organization quota"
          description={
            workspace
              ? `Organizations linked to workspace "${workspace.name}".`
              : 'Organizations linked to this workspace.'
          }
        />
        {orgsQuery.isError ? (
          <div className="px-5 pb-5">
            <ErrorState
              title="Could not load organizations"
              message={(orgsQuery.error as Error).message}
              onRetry={() => void orgsQuery.refetch()}
            />
          </div>
        ) : orgsQuery.isLoading ? (
          <div className="space-y-2 px-5 pb-5">
            <Skeleton className="h-14 w-full" />
          </div>
        ) : organizations.length === 0 ? (
          <EmptyState
            icon={<CreditCard className="h-5 w-5" />}
            title="No GitHub organization linked"
            description="Install the Hopper GitHub App or sync repositories in this workspace to view live organization usage."
          />
        ) : (
          <div className="space-y-4 px-5 pb-5">
            {organizations.length > 1 ? (
              <div className="flex flex-wrap gap-2">
                {organizations.map((org) => (
                  <Button
                    key={org.id}
                    size="sm"
                    variant={org.id === activeOrg?.id ? 'primary' : 'secondary'}
                    onClick={() => setSelectedOrgId(org.id)}
                  >
                    @{org.login}
                  </Button>
                ))}
              </div>
            ) : null}

            {activeOrg ? (
              <div className="rounded-lg border border-hairline bg-inset/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">@{activeOrg.login}</p>
                    <p className="text-xs text-ink-muted">
                      Installation #{activeOrg.github_installation_id} · Status: {activeOrg.installation_status}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={activeOrg.plan === 'free' ? 'neutral' : 'accent'}>
                      {activeOrg.plan}
                    </Badge>
                    {activeOrg.billing_period_reset_at ? (
                      <span className="text-[11px] text-ink-muted">
                        Resets {formatDate(activeOrg.billing_period_reset_at)}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-ink-secondary">Monthly diagnostic runs</span>
                    <span className="font-mono text-ink">
                      {formatNumber(activeOrg.runs_used_this_period)} / {formatNumber(activeOrg.monthly_run_limit)} ({usagePct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-overlay">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-normal"
                      style={{ width: `${usagePct}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {TIERS.map((tier) => {
          const isCurrent = activeOrg?.plan === tier.id;
          return (
            <Card key={tier.name} className="flex flex-col p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">{tier.name}</h2>
                {isCurrent ? (
                  <Badge tone="accent">Current plan</Badge>
                ) : !SUBSCRIPTIONS_ACTIVE && tier.id !== 'free' ? (
                  <Badge tone="neutral">Inactive</Badge>
                ) : workspace?.type === 'personal' && !activeOrg && tier.name === 'Free' ? (
                  <Badge tone="neutral">Default</Badge>
                ) : null}
              </div>
              <p className="mt-2 font-mono text-2xl font-semibold text-ink">
                {tier.price}
                <span className="text-xs font-normal text-ink-muted">/mo</span>
              </p>
              <dl className="mt-3 space-y-1 text-[11px] text-ink-secondary">
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">Runs</dt>
                  <dd>{tier.runs}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">History</dt>
                  <dd>{tier.history}</dd>
                </div>
              </dl>
              <ul className="mt-3 flex-1 space-y-1.5 border-t border-hairline pt-3 text-[11px] text-ink-secondary">
                {tier.features.map((feature) => (
                  <li key={feature} className="flex gap-1.5">
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-success" aria-hidden />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              {tier.id === 'free' ? (
                <button
                  type="button"
                  disabled
                  className="mt-4 h-8 cursor-default rounded-md border border-hairline bg-overlay px-3 text-xs text-ink-muted"
                >
                  {isCurrent ? 'Active' : 'Included'}
                </button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant={isCurrent ? 'secondary' : 'primary'}
                  className="mt-4 w-full"
                  disabled={!SUBSCRIPTIONS_ACTIVE || !activeOrg || isCurrent}
                  loading={checkoutMutation.isPending && checkoutMutation.variables?.plan === tier.id}
                  title={
                    !SUBSCRIPTIONS_ACTIVE
                      ? 'Subscriptions are currently inactive'
                      : !activeOrg
                        ? 'Link a GitHub organization to start checkout'
                        : isCurrent
                          ? 'Organization is already on this plan'
                          : `Upgrade @${activeOrg.login} to ${tier.name}`
                  }
                  onClick={() => void handleUpgrade(tier.id)}
                >
                  {!SUBSCRIPTIONS_ACTIVE
                    ? 'Subscriptions Inactive'
                    : isCurrent
                      ? 'Current plan'
                      : activeOrg
                        ? `Upgrade to ${tier.name}`
                        : 'Requires organization'}
                </Button>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="mt-4">
        <CardHeader title="How billing is enforced" />
        <ul className="space-y-2 px-5 pb-5 text-xs leading-relaxed text-ink-secondary">
          <li>Quota checks run server-side before a diagnosis is queued.</li>
          <li>Stripe webhooks are signature-verified and processed idempotently.</li>
          <li>No paid plan is activated without a completed checkout session.</li>
          <li>Commercial billing requires Stripe credentials and paid plan provisioning on the deployed worker.</li>
        </ul>
      </Card>
    </>
  );
};

export default BillingPage;
