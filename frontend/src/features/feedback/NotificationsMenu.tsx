import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { IconButton } from '../../components/ui/primitives';
import { MotionDropdown } from '../../components/ui/motion';
import { api } from '../../api/client';
import { queryKeys, useNotificationsQuery } from '../../api/hooks';
import { cn } from '../../lib/cn';

export const NotificationsMenu: React.FC<{ enabled: boolean }> = ({ enabled }) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const notificationsQuery = useNotificationsQuery(enabled);
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const items = notificationsQuery.data?.notifications ?? [];

  if (!enabled) return null;

  const handleMarkOne = async (id: string, linkRoute?: string | null, isRead?: boolean) => {
    try {
      if (!isRead) {
        await api.markNotificationRead(id);
        await qc.invalidateQueries({ queryKey: queryKeys.notifications });
      }
    } catch {
      // Non-fatal
    }
    setOpen(false);
    if (linkRoute) {
      navigate(linkRoute);
    }
  };

  const handleMarkAll = async () => {
    try {
      await api.markAllNotificationsRead();
      await qc.invalidateQueries({ queryKey: queryKeys.notifications });
    } catch {
      // Non-fatal
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <IconButton
          ref={triggerRef}
          label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((v) => !v)}
        >
          <Bell className="h-4 w-4" aria-hidden />
        </IconButton>
        {unreadCount > 0 ? (
          <span
            aria-hidden
            className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-contrast"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </div>

      <MotionDropdown
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        origin="top-right"
        role="dialog"
        ariaLabel="Notifications"
        className="right-0 top-10 w-80 max-w-[90vw] p-0"
      >
        <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
          <span className="text-xs font-semibold text-ink">Notifications</span>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={handleMarkAll}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
            >
              <CheckCheck className="h-3 w-3" aria-hidden />
              <span>Mark all read</span>
            </button>
          ) : null}
        </div>

        <div className="max-h-80 divide-y divide-hairline overflow-y-auto">
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-ink-muted">
              No notifications yet.
            </p>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => handleMarkOne(n.id, n.link_route, n.is_read)}
                className={cn(
                  'block w-full px-3 py-2.5 text-left transition-colors hover:bg-overlay/70',
                  !n.is_read && 'bg-accent/5'
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-medium text-ink">{n.title}</p>
                  {!n.is_read ? (
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="Unread" />
                  ) : null}
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11px] text-ink-secondary">{n.body}</p>
                <p className="mt-1 text-[10px] text-ink-faint">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </button>
            ))
          )}
        </div>
      </MotionDropdown>
    </div>
  );
};
