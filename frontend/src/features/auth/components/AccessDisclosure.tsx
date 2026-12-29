'use client';

import { ShieldCheck } from 'lucide-react';
import { GITHUB_PERMISSION_GROUPS } from '../permissions';
import { PermissionGroup } from './PermissionGroup';

export function AccessDisclosure() {
  return (
    <div className="space-y-3">
      {GITHUB_PERMISSION_GROUPS.map((group) => (
        <PermissionGroup key={group.id} group={group} />
      ))}

      <div className="flex items-start gap-2 rounded-lg border border-hairline bg-raised px-3 py-2.5 text-[11.5px] leading-[1.5] text-ink-secondary">
        <ShieldCheck
          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
          aria-hidden="true"
        />
        <p>
          Sessions use server-validated <code className="font-mono text-[11px] text-ink">HttpOnly</code> cookies—GitHub tokens are never stored in browser storage. Logs are scrubbed for secrets before AI analysis.
        </p>
      </div>
    </div>
  );
}
