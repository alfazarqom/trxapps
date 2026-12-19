import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CreditCard,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  RotateCcw,
  ShieldCheck,
  Store,
  Truck,
  Wrench,
} from 'lucide-react';
import { ASSETS } from '../../data';
import type { PageId } from '../../types';
import { SafeImage } from '../ui/Primitives';

/* ---------------------- Customer Service ---------------------- */
interface CustomerServicePageProps {
  initialTab?: string;
  onNavigate: (page: PageId) => void;
}

const CS_TABS = [
  { id: 'faq', label: 'FAQ' },
  { id: 'shipping-policy', label: 'Shipping Policy' },
  { id: 'returns-refunds', label: 'Returns & Refunds' },
  { id: 'warranty-policy', label: 'Warranty Policy' },
];

const FAQS = [
  {
    q: 'How does Same-Day Pickup at Apple TRX work?',
    a: 'Place your order before 18:00 MYT and select Pickup at The Exchange TRX. You will receive a ready notification with your pickup pass within 2 hours.',
  },
  {
    q: 'Can I trade in my old iPhone online or in store?',
    a: 'Yes. Bring your eligible device to Apple The Exchange TRX for an instant assessment and up to RM 3,450 credit toward a new iPhone or Mac.',
  },
  {
    q: 'Are 0% Easy Payment Plans available?',
    a: '0% installment plans up to 24 months are available on orders above RM 1,000 with participating Malaysian bank credit cards.',
  },
];

export function CustomerServicePage({
  initialTab,
  onNavigate,
}: CustomerServicePageProps) {
  const [tab, setTab] = useState(
    CS_TABS.some((t) => t.id === initialTab) ? (initialTab as string) : 'faq'
  );
  const [openFaq, setOpenFaq] = useState<number>(0);

  useEffect(() => {
    if (initialTab && CS_TABS.some((t) => t.id === initialTab)) {
      setTab(initialTab);
    }
  }, [initialTab]);

  return (
    <div className="w-full max-w-3xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-8 md:pb-12 flex flex-col gap-6">
        <div role="tablist" aria-label="Customer service topics" className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {CS_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`shrink-0 min-h-[44px] px-4 py-2 rounded-full text-[12px] md:text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-light-inverse-surface text-light-inverse-on-surface'
                    : 'bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'faq' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Frequently Asked Questions</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Quick answers for orders, store pickup at The Exchange TRX, and Apple device support.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              {FAQS.map((item, i) => {
                const expanded = openFaq === i;
                return (
                  <article
                    key={item.q}
                    className="rounded-[16px] bg-light-surface-container-lowest shadow-card overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpenFaq(expanded ? -1 : i)}
                      className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-2 text-left"
                    >
                      <span className="text-[13px] md:text-[14px] font-semibold text-light-on-surface">
                        {item.q}
                      </span>
                      {expanded ? (
                        <ChevronUp className="w-5 h-5 text-light-on-surface-variant shrink-0" />
                      ) : (
                        <ChevronDown className="w-5 h-5 text-light-on-surface-variant shrink-0" />
                      )}
                    </button>
                    {expanded && (
                      <div className="px-4 pb-4">
                        <p className="text-[13px] leading-[19px] text-light-on-surface-variant">{item.a}</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'shipping-policy' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Shipping Policy</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Free insured delivery across Peninsular and East Malaysia, or rapid pickup at The Exchange TRX.
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">TRX Store Pickup</h3>
                  <p className="text-[12px] text-light-on-surface-variant">Ready in 2 hours · Ground Floor, TRX</p>
                </div>
                <span className="text-[12px] font-semibold text-light-tertiary">FREE</span>
              </div>
              <div className="border-t border-light-outline-variant pt-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">Klang Valley Express</h3>
                  <p className="text-[12px] text-light-on-surface-variant">Next business day · Signature required</p>
                </div>
                <span className="text-[12px] font-semibold text-light-on-surface tabular-nums">RM 15</span>
              </div>
              <div className="border-t border-light-outline-variant pt-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">Nationwide Standard</h3>
                  <p className="text-[12px] text-light-on-surface-variant">2–4 business days · Free above RM 350</p>
                </div>
                <span className="text-[12px] font-semibold text-light-tertiary">FREE</span>
              </div>
            </article>
          </section>
        )}

        {tab === 'returns-refunds' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Returns &amp; Refunds</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Changed your mind? Return eligible Apple products within 14 calendar days of delivery or pickup.
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <RotateCcw className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">14-Day Return Window</h3>
                  <p className="text-[12px] leading-[18px] text-light-on-surface-variant">
                    Items must be in original packaging with all accessories, cables, and documentation intact.
                  </p>
                </div>
              </div>
              <div className="border-t border-light-outline-variant pt-4 flex items-start gap-3">
                <CreditCard className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">Refund Processing</h3>
                  <p className="text-[12px] leading-[18px] text-light-on-surface-variant">
                    Refunds are issued to your original payment method within 3–5 business days for FPX/eWallet, or 7–14 days for cards.
                  </p>
                </div>
              </div>
            </article>
          </section>
        )}

        {tab === 'warranty-policy' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Warranty Policy</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Every Apple hardware product sold at Apple Store Malaysia includes official coverage.
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-light-tertiary shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">1-Year Apple Limited Warranty</h3>
                  <p className="text-[12px] leading-[18px] text-light-on-surface-variant">
                    Covers manufacturing defects and includes 90 days of complimentary technical support.
                  </p>
                </div>
              </div>
              <div className="border-t border-light-outline-variant pt-4 flex items-start gap-3">
                <Wrench className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">AppleCare+ &amp; Genius Bar</h3>
                  <p className="text-[12px] leading-[18px] text-light-on-surface-variant">
                    Add AppleCare+ within 60 days of purchase for accidental damage protection and priority service at Apple TRX.
                  </p>
                </div>
              </div>
            </article>
          </section>
        )}

        <article className="p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-1">
          <h3 className="text-[17px] font-semibold text-light-on-surface">Still need help?</h3>
          <p className="text-[12px] text-light-on-surface-variant">
            Our Apple TRX Specialists are online daily from 10:00 to 22:00 MYT.
          </p>
        </article>

        <button
          type="button"
          onClick={() => onNavigate('live-chat')}
          className="hidden md:inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
        >
          <MessageCircle className="w-5 h-5" />
          <span>Contact Us via Live Chat</span>
        </button>
    </div>
  );
}

/* ---------------------- About Us ---------------------- */
interface AboutPageProps {
  onNavigate: (page: PageId) => void;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function AboutPage({ onNavigate }: AboutPageProps) {
  return (
    <div className="w-full max-w-4xl mx-auto pb-8 md:pb-12 flex flex-col gap-6">
        <section className="flex flex-col gap-4">
          <div className="relative w-full h-56 md:h-80 overflow-hidden rounded-b-[20px] md:rounded-[20px] md:mt-6 bg-dark-background">
            <SafeImage
              src={ASSETS.heroStore}
              alt="Apple Store – The Exchange TRX interior in Kuala Lumpur"
              dark
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-dark-background via-dark-background/55 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 md:p-8 flex flex-col gap-1">
              <span className="text-[12px] font-medium text-dark-on-surface">Floor 1 · L1.40</span>
              <h2 className="text-[22px] md:text-[32px] leading-[28px] md:leading-[38px] font-bold text-dark-on-surface text-balance">
                Apple Store – The Exchange TRX
              </h2>
            </div>
          </div>

          <p className="px-4 md:px-0 text-[15px] leading-[22px] text-light-on-surface text-pretty">
            Apple retail store offering iPhones, iPads, and other Apple products in a modern, beautifully designed retail space.
          </p>
        </section>

        <section className="px-4 md:px-0 flex flex-col gap-2.5">
          <h2 className="text-[15px] font-semibold text-light-on-surface">Available Services</h2>
          <div className="grid grid-cols-2 gap-3">
            <article className="p-4 rounded-[16px] bg-light-surface-container-lowest shadow-card flex items-center gap-2.5">
              <Store className="w-5 h-5 text-light-primary shrink-0" />
              <span className="text-[13px] md:text-[14px] font-semibold text-light-on-surface">In-store Pick-up</span>
            </article>
            <article className="p-4 rounded-[16px] bg-light-surface-container-lowest shadow-card flex items-center gap-2.5">
              <Truck className="w-5 h-5 text-light-primary shrink-0" />
              <span className="text-[13px] md:text-[14px] font-semibold text-light-on-surface">Home Delivery</span>
            </article>
          </div>
        </section>

        <section className="px-4 md:px-0 flex flex-col gap-2.5">
          <h2 className="text-[15px] font-semibold text-light-on-surface">Store Address</h2>
          <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <MapPin className="w-5 h-5 text-light-primary shrink-0 mt-0.5" />
              <div className="flex flex-col gap-1">
                <span className="text-[13px] md:text-[14px] font-semibold text-light-on-surface">
                  Location: Floor 1, The Exchange TRX
                </span>
                <span className="text-[12px] md:text-[13px] leading-[18px] text-light-on-surface-variant text-pretty">
                  L1.40, The Exchange TRX, Persiaran TRX, Tun Razak Exchange, 55188 Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia.
                </span>
              </div>
            </div>
            <div className="border-t border-light-outline-variant pt-3.5 flex items-center gap-3">
              <Phone className="w-5 h-5 text-light-primary shrink-0" />
              <span className="text-[12px] md:text-[13px] font-medium text-light-on-surface tabular-nums">
                +60 3-9212 8800
              </span>
            </div>
            <div className="border-t border-light-outline-variant pt-3.5 flex items-center gap-3">
              <Mail className="w-5 h-5 text-light-primary shrink-0" />
              <span className="text-[12px] md:text-[13px] text-light-on-surface">support@applestore.my</span>
            </div>
          </article>
        </section>

        <section className="px-4 md:px-0 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-light-on-surface">Opening Hours</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-[12px] font-medium">
              Open Daily
            </span>
          </div>
          <p className="text-[12px] text-light-on-surface-variant">Operating Hours: Daily, 10:00 AM – 10:00 PM.</p>
          <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-2.5">
            <div className="flex items-center justify-between pb-1.5 border-b border-light-outline-variant text-[12px] font-medium text-light-on-surface-variant">
              <span>Day</span>
              <span>Business Hours</span>
            </div>
            {DAYS.map((day) => (
              <div key={day} className="flex items-center justify-between text-[13px]">
                <span className="text-light-on-surface">{day}</span>
                <span className="font-medium text-light-on-surface tabular-nums">10:00 AM – 10:00 PM</span>
              </div>
            ))}
          </article>
        </section>

        <div className="hidden md:block px-0">
          <button
            type="button"
            onClick={() => onNavigate('live-chat')}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
          >
            <MessageCircle className="w-5 h-5" />
            <span>Chat with Apple TRX</span>
          </button>
        </div>
    </div>
  );
}

/* ---------------------- Legal & Policies ---------------------- */
const LEGAL_TABS = [
  { id: 'privacy-policy', label: 'Privacy Policy' },
  { id: 'terms-conditions', label: 'Terms & Conditions' },
  { id: 'cookie-policy', label: 'Cookie Policy' },
  { id: 'disclaimer', label: 'Disclaimer' },
];

export function LegalPage({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState(
    LEGAL_TABS.some((t) => t.id === initialTab) ? (initialTab as string) : 'privacy-policy'
  );

  useEffect(() => {
    if (initialTab && LEGAL_TABS.some((t) => t.id === initialTab)) {
      setTab(initialTab);
    }
  }, [initialTab]);

  return (
    <div className="w-full max-w-3xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-12 flex flex-col gap-6">
        <div role="tablist" aria-label="Legal policies" className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {LEGAL_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`shrink-0 min-h-[44px] px-4 py-2 rounded-full text-[12px] md:text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-light-inverse-surface text-light-inverse-on-surface'
                    : 'bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === 'privacy-policy' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Privacy Policy</h2>
              <p className="text-[12px] font-medium text-light-on-surface-variant">
                Effective: 1 January 2026 · PDPA Malaysia
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div>
                <h3 className="text-[15px] font-semibold text-light-on-surface mb-1">Personal Data Protection</h3>
                <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                  Apple Store Malaysia processes your name, contact details, delivery address, and order history strictly in accordance with the Personal Data Protection Act 2010 (PDPA).
                </p>
              </div>
              <div className="border-t border-light-outline-variant pt-4">
                <h3 className="text-[15px] font-semibold text-light-on-surface mb-1">How We Use Information</h3>
                <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                  Your information is used to fulfill orders, verify store pickups at The Exchange TRX, manage warranty registration, and provide requested support.
                </p>
              </div>
              <div className="border-t border-light-outline-variant pt-4">
                <h3 className="text-[15px] font-semibold text-light-on-surface mb-1">Your Rights</h3>
                <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                  You may request access to, correction of, or deletion of your personal data at any time through your account settings or our support team.
                </p>
              </div>
            </article>
          </section>
        )}

        {tab === 'terms-conditions' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Terms &amp; Conditions</h2>
              <p className="text-[12px] font-medium text-light-on-surface-variant">
                Governed by the Laws of Malaysia
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div>
                <h3 className="text-[15px] font-semibold text-light-on-surface mb-1">Pricing &amp; Availability</h3>
                <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                  All prices are stated in Malaysian Ringgit (MYR / RM) and include applicable SST. Flash Sale and Trade-In offers are subject to stock availability.
                </p>
              </div>
              <div className="border-t border-light-outline-variant pt-4">
                <h3 className="text-[15px] font-semibold text-light-on-surface mb-1">Order Acceptance</h3>
                <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                  An order is confirmed once payment is authorized and you receive an official Apple TRX order confirmation number.
                </p>
              </div>
            </article>
          </section>
        )}

        {tab === 'cookie-policy' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Cookie Policy</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Manage how cookies keep your shopping bag and preferences synced.
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">Strictly Necessary</h3>
                  <p className="text-[12px] text-light-on-surface-variant">
                    Shopping bag, sign-in session, and checkout security.
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-light-tertiary-container text-light-on-tertiary-container text-[12px] font-medium shrink-0">
                  Always On
                </span>
              </div>
              <div className="border-t border-light-outline-variant pt-4 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-[15px] font-semibold text-light-on-surface">Analytics &amp; Personalization</h3>
                  <p className="text-[12px] text-light-on-surface-variant">
                    Helps improve product recommendations at Apple TRX.
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-light-secondary-container text-light-on-secondary-container text-[12px] font-medium shrink-0">
                  Enabled
                </span>
              </div>
            </article>
          </section>
        )}

        {tab === 'disclaimer' && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-[22px] font-bold text-light-on-surface">Disclaimer</h2>
              <p className="text-[15px] text-light-on-surface-variant">
                Important notices regarding product specifications, imagery, and trade-in estimates.
              </p>
            </div>
            <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3">
              <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                Product images are for illustrative purposes. Trade-in values are estimates and require physical inspection of device condition at Apple The Exchange TRX.
              </p>
              <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                Apple, iPhone, MacBook Air, iPad Pro, Apple Watch, and AirPods are trademarks of Apple Inc., registered in the U.S. and other countries.
              </p>
            </article>
          </section>
        )}
    </div>
  );
}

/* ---------------------- Payment & Security ---------------------- */
const PAYMENT_TABS = [
  { id: 'payment-methods', label: 'Payment Methods' },
  { id: 'secure-checkout', label: 'Secure Checkout' },
  { id: 'refund-info', label: 'Refund Information' },
];

export function PaymentSecurityPage({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState(
    PAYMENT_TABS.some((t) => t.id === initialTab) ? (initialTab as string) : 'payment-methods'
  );

  useEffect(() => {
    if (initialTab && PAYMENT_TABS.some((t) => t.id === initialTab)) {
      setTab(initialTab);
    }
  }, [initialTab]);

  return (
    <div className="w-full max-w-3xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-12 flex flex-col gap-6">
        <div role="tablist" aria-label="Payment and security topics" className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {PAYMENT_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`shrink-0 min-h-[44px] px-4 py-2 rounded-full text-[12px] md:text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-light-inverse-surface text-light-inverse-on-surface'
                    : 'bg-light-surface-container-lowest text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <article className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3">
          {tab === 'payment-methods' && (
            <>
              <h2 className="text-[20px] font-bold text-light-on-surface">Accepted Payment Methods</h2>
              <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                Pay securely using Malaysian Bank Transfer (FPX), E-Wallet, Visa / Mastercard Credit Cards (with 0% installment plans), or Cash on Delivery for eligible Klang Valley orders.
              </p>
            </>
          )}
          {tab === 'secure-checkout' && (
            <>
              <h2 className="text-[20px] font-bold text-light-on-surface">Secure Checkout</h2>
              <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                Every Apple TRX transaction is protected with industry-standard TLS encryption and verified card authentication before order confirmation.
              </p>
            </>
          )}
          {tab === 'refund-info' && (
            <>
              <h2 className="text-[20px] font-bold text-light-on-surface">Refund Information</h2>
              <p className="text-[13px] leading-[19px] text-light-on-surface-variant">
                Approved refunds return to your original payment method within 3–5 business days for FPX and E-Wallet, or 7–14 business days for credit cards.
              </p>
            </>
          )}
        </article>
    </div>
  );
}
