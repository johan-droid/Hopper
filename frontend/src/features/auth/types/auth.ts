export type AuthModalMode = 'signin' | 'signup';

export type AuthModalState = 'idle' | 'redirecting' | 'error';

export type PermissionAccess = 'read' | 'write' | 'read-write';

export type PermissionRequirement = 'required' | 'optional' | 'separate';

export interface PermissionEntry {
  id: string;
  label: string;
  scopeOrCapability: string;
  purpose: string;
  access: PermissionAccess;
  requirement: PermissionRequirement;
}

export interface PermissionGroupData {
  id: 'account' | 'repository';
  title: string;
  subtitle: string;
  authorityBadge: string;
  entries: PermissionEntry[];
  note?: string;
}
