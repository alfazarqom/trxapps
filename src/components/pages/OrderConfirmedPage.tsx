import { CheckCircle2, Clock, MessageCircle, QrCode, XCircle } from 'lucide-react';
import { buildWhatsAppConfirmationUrl } from '../../api/orders';
import { isSafeHttpUrl } from '../../api/products';
import type { OrderRecord, PageId } from '../../types';
import { Price } from '../ui/Primitives';

interface OrderConfirmedPageProps {
  order: OrderRecord | null;
  onNavigate: (page: PageId) => void;
}

function formatExpiryLabel(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    return `${new Intl.DateTimeFormat('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)} MYT`;
  } catch {
    return null;
  }
}

export function OrderConfirmedPage({ order, onNavigate }: OrderConfirmedPageProps) {
  if (!order) {
    return (
      <div className="flex-1 w-full max-w-lg mx-auto flex flex-col items-center justify-center text-center gap-4 px-4 py-16">
        <div className="w-16 h-16 rounded-full bg-light-surface-container text-light-on-surface-variant flex items-center justify-center">
          <QrCode className="w-7 h-7" strokeWidth={1.6} aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="text-[18px] font-semibold text-light-on-surface">No active order yet</h1>
          <p className="text-[14px] text-light-on-surface-variant">
            Orders you place at checkout will appear here.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('shop')}
          className="min-h-[48px] px-6 rounded-full bg-light-primary text-light-on-primary text-[15px] font-semibold hover:bg-light-primary-container transition-colors"
        >
          Browse Shop
        </button>
      </div>
    );
  }

  const itemSummary = order.items.map((i) => i.title).join(', ') || 'Apple TRX Order';
  const isPending = order.status === 'Pending Confirmation';
  const isRejected = order.status === 'Rejected';
  const cleanOrderId = order.orderNumber.replace(/^#/, '');
  const candidateWaUrl = order.whatsappUrl ?? buildWhatsAppConfirmationUrl(cleanOrderId);
  const safeWaUrl = isSafeHttpUrl(candidateWaUrl) ? candidateWaUrl : null;
  const expiryLabel = formatExpiryLabel(order.expiresAt);

  const heroBadgeClass = isRejected
    ? 'bg-light-error-container text-light-on-error-container'
    : isPending
      ? 'bg-light-secondary-container text-light-on-secondary-container'
      : 'bg-light-tertiary-container text-light-on-tertiary-container';

  const statusPillClass = isRejected
    ? 'bg-light-error-container text-light-on-error-container'
    : isPending
      ? 'bg-light-secondary-container text-light-on-secondary-container'
      : 'bg-light-tertiary-container text-light-on-tertiary-container';

  return (
    <div className="flex-1 w-full max-w-lg mx-auto flex flex-col justify-center gap-6 px-4 py-10">
      {/* Confirmation Hero */}
      <header className="flex flex-col items-center text-center gap-3">
        <div className={`w-16 h-16 rounded-full flex items-center justify-center ${heroBadgeClass}`}>
          {isRejected ? (
            <XCircle className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
          ) : isPending ? (
            <Clock className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-8 h-8" strokeWidth={2} aria-hidden="true" />
          )}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-light-on-surface-variant tabular-nums">
            {order.orderNumber}
          </span>
          <h1 className="text-[22px] md:text-[28px] leading-[28px] md:leading-[34px] font-bold text-light-on-surface text-balance">
            {isRejected
              ? 'Order Rejected'
              : isPending
                ? 'Confirm via WhatsApp'
                : 'Order Confirmed'}
          </h1>
          <p className="text-[15px] leading-[22px] text-light-on-surface-variant text-pretty">
            {isRejected
              ? 'This order was rejected or exceeded the 6-hour confirmation limit.'
              : isPending
                ? 'Send your Order ID on WhatsApp to receive the confirmation flow. Unconfirmed orders expire in 6 hours.'
                : 'Your pickup pass is ready for Apple The Exchange TRX.'}
          </p>
        </div>
      </header>

      {/* Order / Pickup Pass Card */}
      <section
        aria-labelledby="heading-pickup-pass"
        className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="heading-pickup-pass" className="text-[15px] font-semibold text-light-on-surface">
            {isPending ? 'Order Summary' : 'Pickup Pass'}
          </h2>
          <span className={`px-2.5 py-0.5 rounded-full text-[12px] font-medium ${statusPillClass}`}>
            {order.status}
          </span>
        </div>

        <div className="p-3.5 rounded-[12px] bg-light-surface-container-low flex items-center gap-3">
          <QrCode className="w-8 h-8 text-light-on-surface shrink-0" strokeWidth={1.7} aria-hidden="true" />
          <div className="flex flex-col min-w-0">
            <span className="text-[14px] font-semibold text-light-on-surface tabular-nums truncate">
              {cleanOrderId}
            </span>
            <span className="text-[12px] text-light-on-surface-variant">
              {isPending
                ? 'Share this Order ID on WhatsApp to confirm'
                : 'Show at Level G Pickup Counter'}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {expiryLabel && isPending && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12px] text-light-on-surface-variant">Auto-Reject At</span>
              <span className="text-[12px] font-medium text-light-error tabular-nums">
                {expiryLabel}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-light-on-surface-variant">Fulfillment</span>
            <span className="text-[12px] font-medium text-light-on-surface tabular-nums">
              {order.pickupWindow}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-light-on-surface-variant">Items</span>
            <span className="text-[12px] text-light-on-surface text-right truncate max-w-[65%]">
              {itemSummary}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] text-light-on-surface-variant">Total</span>
            <Price amount={order.totalPaid} className="text-[14px] font-semibold text-light-on-surface" />
          </div>
        </div>

        {isPending && safeWaUrl && (
          <a
            href={safeWaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
          >
            <MessageCircle className="w-5 h-5" aria-hidden="true" />
            <span>Send Order ID via WhatsApp</span>
          </a>
        )}
      </section>

      {/* Actions (Desktop inline) */}
      <div className="hidden md:flex flex-col gap-2.5 pt-2">
        <button
          type="button"
          onClick={() => onNavigate('profile')}
          className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
        >
          Track Order
        </button>
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="w-full inline-flex items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-surface-container text-light-on-surface hover:bg-light-surface-container-high text-[15px] font-semibold transition-colors"
        >
          Back to Home
        </button>
      </div>
    </div>
  );
}
