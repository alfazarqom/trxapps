import { ArrowLeft, Bell, Home, MessageCircle, ShoppingBag, Store, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { ASSETS } from '../../data';
import type { PageId } from '../../types';
import { SafeImage } from '../ui/Primitives';

interface AppHeaderProps {
  currentPage: PageId;
  onNavigate: (page: PageId, hash?: string) => void;
  bagCount: number;
  unreadCount: number;
}

export function AppHeader({ currentPage, onNavigate, bagCount, unreadCount }: AppHeaderProps) {
  const navItems: Array<{ id: PageId; label: string }> = [
    { id: 'home', label: 'Home' },
    { id: 'shop', label: 'Shop' },
    { id: 'live-chat', label: 'Live Chat' },
    { id: 'about', label: 'Store Info' },
  ];

  return (
    <header className="shrink-0 relative z-30 bg-light-surface/95 backdrop-blur-md border-b border-light-outline-variant">
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 py-2.5 md:py-3">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="inline-flex items-center gap-2 min-h-[44px] whitespace-nowrap shrink-0 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
        >
          <SafeImage
            src={ASSETS.logo}
            alt="Apple TRX logo"
            className="w-6 h-6 object-contain shrink-0"
          />
          <span className="text-[17px] leading-[22px] font-semibold tracking-[-0.2px] text-light-on-surface">
            Apple TRX
          </span>
        </button>

        <nav aria-label="Primary desktop navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`whitespace-nowrap shrink-0 text-[14px] font-medium py-1 transition-colors border-b-2 ${
                  active
                    ? 'text-light-primary border-light-primary'
                    : 'text-light-on-surface-variant border-transparent hover:text-light-on-surface'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
            className={`relative inline-flex items-center justify-center w-11 h-11 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
              currentPage === 'notifications'
                ? 'text-light-primary bg-light-surface-container'
                : 'text-light-on-surface hover:bg-light-surface-container'
            }`}
          >
            <Bell className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
            {unreadCount > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-light-error"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('bag')}
            aria-label={`Shopping bag (${bagCount} items)`}
            className={`relative inline-flex items-center justify-center w-11 h-11 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
              currentPage === 'bag'
                ? 'text-light-primary bg-light-surface-container'
                : 'text-light-on-surface hover:bg-light-surface-container'
            }`}
          >
            <ShoppingBag className="w-5 h-5" strokeWidth={1.8} aria-hidden="true" />
            {bagCount > 0 && (
              <span className="absolute top-1.5 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-light-primary text-light-on-primary text-[11px] font-semibold leading-[18px] text-center tabular-nums">
                {bagCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-label="Profile"
            className={`inline-flex items-center justify-center w-11 h-11 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
              currentPage === 'profile'
                ? 'text-light-primary bg-light-surface-container'
                : 'text-light-on-surface hover:bg-light-surface-container'
            }`}
          >
            <User className="w-5 h-5" strokeWidth={currentPage === 'profile' ? 2.4 : 1.8} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}

interface SubHeaderProps {
  title: string;
  onBack: () => void;
  backLabel?: string;
  rightSlot?: ReactNode;
}

export function SubHeader({ title, onBack, backLabel = 'Back', rightSlot }: SubHeaderProps) {
  return (
    <header className="shrink-0 relative z-30 bg-light-surface/95 backdrop-blur-md border-b border-light-outline-variant">
      <div className="max-w-5xl mx-auto flex items-center justify-between gap-2 px-4 md:px-6 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className="inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface hover:bg-light-surface-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" strokeWidth={1.9} aria-hidden="true" />
        </button>
        <h1 className="truncate text-[15px] leading-[20px] font-semibold tracking-[-0.1px] text-light-on-surface">
          {title}
        </h1>
        <div className="min-w-[44px] flex items-center justify-end shrink-0">{rightSlot}</div>
      </div>
    </header>
  );
}

interface BottomNavProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
}

export function BottomNav({ currentPage, onNavigate }: BottomNavProps) {
  const tabs: Array<{ id: PageId; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'shop', label: 'Shop', icon: Store },
    { id: 'live-chat', label: 'Live Chat', icon: MessageCircle },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="md:hidden shrink-0 relative z-30 flex items-center justify-around px-4 py-1 bg-light-surface/95 backdrop-blur-md border-t border-light-outline-variant"
    >
      {tabs.map((tab) => {
        const active = currentPage === tab.id;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onNavigate(tab.id)}
            className={`min-h-[48px] min-w-[72px] flex flex-col items-center justify-center gap-1 rounded-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
              active
                ? 'text-light-primary'
                : 'text-light-on-surface-variant hover:text-light-on-surface'
            }`}
          >
            <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
            <span className="text-[11px] leading-[14px] font-medium whitespace-nowrap">{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function StoreFooter({ onNavigate }: { onNavigate: (page: PageId, hash?: string) => void }) {
  return (
    <footer className="mt-4 bg-dark-background text-dark-on-surface">
      <div className="max-w-6xl mx-auto px-4 md:px-6 py-8 md:py-12 flex flex-col gap-6">
        <div className="flex items-start gap-3">
          <SafeImage
            src={ASSETS.logo}
            alt="Apple Store Malaysia logo"
            dark
            className="w-8 h-8 object-contain shrink-0 brightness-0 invert"
          />
          <div className="flex flex-col gap-1">
            <span className="text-[15px] leading-[20px] font-semibold tracking-[-0.1px] text-dark-on-surface">
              Apple Store Malaysia
            </span>
            <p className="text-[12px] leading-[16px] text-dark-on-surface-variant">
              Your trusted destination for Apple accessories.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-6 py-6 border-y border-dark-outline-variant">
          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-dark-on-surface">Customer Service</h3>
            <ul className="flex flex-col gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('live-chat')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Contact Us
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'faq')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  FAQ
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'shipping-policy')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Shipping Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'returns-refunds')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Returns &amp; Refunds
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('customer-service', 'warranty-policy')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Warranty Policy
                </button>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-dark-on-surface">Legal</h3>
            <ul className="flex flex-col gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('legal', 'privacy-policy')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('legal', 'terms-conditions')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Terms &amp; Conditions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('legal', 'cookie-policy')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Cookie Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('legal', 'disclaimer')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Disclaimer
                </button>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-dark-on-surface">Company</h3>
            <ul className="flex flex-col gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about', 'about-us')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  About Us
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about', 'business-info')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Business Information
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('about', 'contact-info')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Contact Information
                </button>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-dark-on-surface">Payment &amp; Security</h3>
            <ul className="flex flex-col gap-1.5">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('payment-security', 'payment-methods')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Payment Methods
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('payment-security', 'secure-checkout')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Secure Checkout
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('payment-security', 'refund-info')}
                  className="text-[12px] text-dark-on-surface-variant hover:text-dark-on-surface transition-colors text-left"
                >
                  Refund Information
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-1 text-[12px] text-dark-on-surface-variant">
          <span>© 2026 Apple Store Malaysia. All Rights Reserved.</span>
          <span className="font-medium tabular-nums">Malaysia · MYR (RM)</span>
        </div>
      </div>
    </footer>
  );
}
