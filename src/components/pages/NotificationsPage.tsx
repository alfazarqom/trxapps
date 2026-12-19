import { ArrowLeftRight, Bell, Package, Tag } from 'lucide-react';
import type { AppNotification } from '../../types';

interface NotificationsPageProps {
  notifications: AppNotification[];
  onOpenNotification: (n: AppNotification) => void;
}

export function NotificationsPage({
  notifications,
  onOpenNotification,
}: NotificationsPageProps) {
  if (notifications.length === 0) {
    return (
      <div className="w-full max-w-2xl mx-auto px-4 md:px-6 py-20 flex flex-col items-center text-center gap-3">
        <div className="w-14 h-14 rounded-full bg-light-surface-container flex items-center justify-center text-light-on-surface-variant">
          <Bell className="w-6 h-6" strokeWidth={1.7} aria-hidden="true" />
        </div>
        <h2 className="text-[16px] font-semibold text-light-on-surface">No notifications yet</h2>
        <p className="text-[13px] text-light-on-surface-variant">
          Order updates and confirmations will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-2xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-8 flex flex-col gap-3">
      {notifications.map((n) => {
        const iconWrap =
          n.kind === 'order'
            ? 'bg-light-tertiary-container text-light-on-tertiary-container'
            : n.kind === 'promo'
              ? 'bg-light-error-container text-light-on-error-container'
              : 'bg-light-surface-container text-light-primary';
        const Icon = n.kind === 'order' ? Package : n.kind === 'promo' ? Tag : ArrowLeftRight;

        return (
          <button
            key={n.id}
            type="button"
            onClick={() => onOpenNotification(n)}
            className={`w-full text-left p-3.5 md:p-4 rounded-[16px] bg-light-surface-container-lowest shadow-card flex items-start gap-3 hover:bg-light-surface-bright transition-colors ${
              !n.read ? 'ring-1 ring-light-primary/20' : ''
            }`}
          >
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${iconWrap}`}>
              <Icon className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="truncate text-[13px] md:text-[14px] font-semibold text-light-on-surface">
                  {n.title}
                </h2>
                <span className="text-[12px] font-medium text-light-on-surface-variant shrink-0 tabular-nums">
                  {n.time}
                </span>
              </div>
              <p className="text-[12px] md:text-[13px] leading-[18px] text-light-on-surface-variant text-pretty">
                {n.body}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
