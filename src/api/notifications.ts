import type { AppNotification, PageId } from '../types';
import { callEdgeFunction } from './client';

interface BackendNotification {
  id: string;
  order_id?: string | null;
  title: string;
  body: string;
  kind: 'order' | 'promo' | 'tradein';
  target_page?: string | null;
  target_hash?: string | null;
  is_read: boolean;
  created_at?: string;
}

const VALID_PAGES = new Set<PageId>([
  'home',
  'shop',
  'product-detail',
  'bag',
  'checkout',
  'shipping-address',
  'order-confirmed',
  'live-chat',
  'notifications',
  'profile',
  'customer-service',
  'about',
  'legal',
  'payment-security',
  'pnl-phone',
  'pnl-login',
  'pnl-register',
]);

function formatNotificationTime(iso?: string): string {
  if (!iso) return 'Recent';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  try {
    return new Intl.DateTimeFormat('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return iso;
  }
}

function mapNotification(row: BackendNotification): AppNotification {
  const rawPage = (row.target_page ?? 'notifications') as PageId;
  const targetPage: PageId = VALID_PAGES.has(rawPage) ? rawPage : 'notifications';
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    time: formatNotificationTime(row.created_at),
    kind: row.kind === 'promo' || row.kind === 'tradein' ? row.kind : 'order',
    targetPage,
    targetHash: row.target_hash ?? undefined,
    read: Boolean(row.is_read),
  };
}

export async function fetchNotifications(): Promise<AppNotification[]> {
  const data = await callEdgeFunction<{
    success?: boolean;
    notifications?: BackendNotification[];
  }>('trxapps-notifications', {
    method: 'GET',
  });

  if (!data.success || !Array.isArray(data.notifications)) return [];
  return data.notifications.map(mapNotification);
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await callEdgeFunction('trxapps-notifications', {
    method: 'POST',
    body: {
      action: 'mark_read',
      notification_id: notificationId,
    },
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await callEdgeFunction('trxapps-notifications', {
    method: 'POST',
    body: { action: 'mark_all_read' },
  });
}
