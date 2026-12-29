'use client';

import type { PermissionAccess, PermissionGroupData, PermissionRequirement } from '../types/auth';

const ACCESS_LABEL: Record<PermissionAccess, string> = {
  read: 'Read',
  write: 'Write',
  'read-write': 'Read/Write',
};

const REQUIREMENT_LABEL: Record<PermissionRequirement, string> = {
  required: 'Required',
  optional: 'Optional',
  separate: 'Separate',
};

interface PermissionGroupProps {
  group: PermissionGroupData;
}

export function PermissionGroup({ group }: PermissionGroupProps) {
  const isAccount = group.id === 'account';

  return (
    <section
      aria-labelledby={`perm-group-${group.id}`}
      className="rounded-lg border border-hairline bg-overlay/35"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
        <div className="min-w-0">
          <h2
            id={`perm-group-${group.id}`}
            className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink"
          >
            {group.title}
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-[1.45] text-ink-muted">
            {group.subtitle}
          </p>
        </div>

        <span
          className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10.5px] font-medium ${
            isAccount
              ? 'border-accent/30 bg-accent/10 text-ink'
              : 'border-hairline bg-raised text-ink-secondary'
          }`}
        >
          {group.authorityBadge}
        </span>
      </div>

      <ul className="divide-y divide-hairline">
        {group.entries.map((entry) => (
          <li key={entry.id} className="px-3.5 py-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <span className="text-[12.5px] font-medium text-ink">
                  {entry.label}
                </span>
                <code className="font-mono text-[11px] text-ink-muted">
                  {entry.scopeOrCapability}
                </code>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10.5px]">
                <span
                  className={`rounded border px-1.5 py-0.5 font-medium ${
                    entry.access === 'write'
                      ? 'border-warning/35 bg-warning/10 text-warning'
                      : 'border-hairline bg-raised text-ink-secondary'
                  }`}
                >
                  {ACCESS_LABEL[entry.access]}
                </span>
                <span className="text-ink-muted">
                  {REQUIREMENT_LABEL[entry.requirement]}
                </span>
              </div>
            </div>

            <p className="mt-1 text-[12px] leading-[1.5] text-ink-secondary">
              {entry.purpose}
            </p>
          </li>
        ))}
      </ul>

      {group.note ? (
        <p className="border-t border-hairline px-3.5 py-2 text-[11.5px] leading-[1.45] text-ink-muted">
          {group.note}
        </p>
      ) : null}
    </section>
  );
}
