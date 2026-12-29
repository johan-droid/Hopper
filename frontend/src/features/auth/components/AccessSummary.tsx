import { GitBranch, Mail, UserCheck } from 'lucide-react';

/**
 * Concise, source-verified GitHub access summary.
 * Matches backend/src/lib/github/user-auth.ts (`scope: 'read:user,user:email'`)
 * and separate GitHub App repository installation.
 */
const ACCESS_ITEMS = [
  {
    id: 'identity',
    icon: UserCheck,
    label: 'Account identity',
    detail: 'Identify your GitHub account.',
  },
  {
    id: 'profile',
    icon: Mail,
    label: 'Profile & email',
    detail: 'Associate your profile and verified email with Hopper.',
  },
  {
    id: 'repositories',
    icon: GitBranch,
    label: 'Repositories',
    detail: 'Accessed separately when you connect repos for CI analysis.',
  },
] as const;

export function AccessSummary() {
  return (
    <div className="space-y-3" aria-label="What Hopper accesses">
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--hp-text-muted)]">
        What Hopper accesses
      </p>
      <ul className="space-y-2.5">
        {ACCESS_ITEMS.map(({ id, icon: Icon, label, detail }) => (
          <li key={id} className="flex items-start gap-2.5 text-left">
            <Icon
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hp-text-muted)]"
              aria-hidden="true"
            />
            <span className="text-[12.5px] leading-[1.45] text-[var(--hp-text-secondary)]">
              <span className="font-medium text-[var(--hp-text)]">{label}</span> — {detail}
            </span>
          </li>
        ))}
      </ul>
      <p className="pt-1 text-[11.5px] leading-relaxed text-[var(--hp-text-muted)]">
        Repository access is managed separately through GitHub.
      </p>
    </div>
  );
}
