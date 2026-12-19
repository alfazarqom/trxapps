import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { ShippingAddress } from '../../types';
import { BottomSheetSelectField } from '../ui/SelectBottomSheet';

interface ShippingAddressPageProps {
  address: ShippingAddress;
  onSave: (addr: ShippingAddress) => void;
}

const LABELS: Array<ShippingAddress['label']> = ['Home', 'Office', 'Other'];
const STATES = [
  { value: 'Johor', label: 'Johor' },
  { value: 'Kedah', label: 'Kedah' },
  { value: 'Kelantan', label: 'Kelantan' },
  { value: 'Melaka', label: 'Melaka' },
  { value: 'Negeri Sembilan', label: 'Negeri Sembilan' },
  { value: 'Pahang', label: 'Pahang' },
  { value: 'Perak', label: 'Perak' },
  { value: 'Perlis', label: 'Perlis' },
  { value: 'Pulau Pinang', label: 'Pulau Pinang' },
  { value: 'Sabah', label: 'Sabah' },
  { value: 'Sarawak', label: 'Sarawak' },
  { value: 'Selangor', label: 'Selangor' },
  { value: 'Terengganu', label: 'Terengganu' },
  { value: 'Kuala Lumpur', label: 'WP Kuala Lumpur' },
  { value: 'Labuan', label: 'WP Labuan' },
  { value: 'Putrajaya', label: 'WP Putrajaya' },
];

const PHONE_PREFIX = '+60';

function stripMalaysiaPrefix(value: string): string {
  return value.replace(/^\s*\+?60[\s-]*/, '');
}

export function ShippingAddressPage({ address, onSave }: ShippingAddressPageProps) {
  const [form, setForm] = useState<ShippingAddress>(() => ({
    ...address,
    phone: stripMalaysiaPrefix(address.phone),
  }));
  const [error, setError] = useState(false);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const localPhone = stripMalaysiaPrefix(form.phone).trim();
    if (!form.name.trim() || !localPhone || !form.street.trim()) {
      setError(true);
      return;
    }
    setError(false);
    onSave({
      ...form,
      name: form.name.trim(),
      phone: `${PHONE_PREFIX} ${localPhone}`,
      street: form.street.trim(),
      postcode: form.postcode.trim(),
      city: form.city.trim(),
    });
  };

  return (
    <div className="w-full max-w-2xl mx-auto px-4 md:px-6 py-4 md:py-8 pb-8 md:pb-12">
        <form id="shipping-address-form" onSubmit={handleSubmit} className="flex flex-col gap-4">
          <section className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3">
            <label htmlFor="ship-label" className="text-[15px] font-semibold text-light-on-surface">
              Address Label
            </label>
            <BottomSheetSelectField
              id="ship-label"
              title="Select Address Label"
              value={form.label}
              onChange={(lbl) => setForm((f) => ({ ...f, label: lbl }))}
              options={LABELS.map((lbl) => ({
                value: lbl,
                label: lbl,
                description:
                  lbl === 'Home'
                    ? 'Residential delivery address'
                    : lbl === 'Office'
                      ? 'Workplace or building lobby'
                      : 'Alternative pickup or recipient location',
              }))}
            />
          </section>

          <section className="p-4 md:p-6 rounded-[16px] bg-light-surface-container-lowest shadow-card flex flex-col gap-3.5">
            <h2 className="text-[15px] font-semibold text-light-on-surface">Recipient &amp; Address</h2>

            <div className="flex flex-col gap-1">
              <label htmlFor="ship-name" className="text-[12px] font-semibold text-light-on-surface">
                Recipient Name
              </label>
              <input
                id="ship-name"
                type="text"
                value={form.name}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }));
                  if (error) setError(false);
                }}
                placeholder="Full name"
                className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="ship-phone" className="text-[12px] font-semibold text-light-on-surface">
                Phone Number
              </label>
              <div className="flex items-stretch h-12 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest overflow-hidden focus-within:ring-2 focus-within:ring-light-primary">
                <span
                  aria-hidden="true"
                  className="shrink-0 inline-flex items-center px-3 bg-light-surface-container-low border-r border-light-outline-variant text-[14px] font-semibold tabular-nums text-light-on-surface"
                >
                  {PHONE_PREFIX}
                </span>
                <input
                  id="ship-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={form.phone}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, phone: stripMalaysiaPrefix(e.target.value) }));
                    if (error) setError(false);
                  }}
                  placeholder="12-345 6789"
                  className="min-w-0 flex-1 h-full px-3 bg-transparent text-[14px] font-semibold tabular-nums text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="ship-street" className="text-[12px] font-semibold text-light-on-surface">
                Street Address &amp; Unit
              </label>
              <textarea
                id="ship-street"
                rows={2}
                value={form.street}
                onChange={(e) => {
                  setForm((f) => ({ ...f, street: e.target.value }));
                  if (error) setError(false);
                }}
                placeholder="Unit number, building, street name"
                className="p-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="ship-postcode" className="text-[12px] font-semibold text-light-on-surface">
                  Postal Code
                </label>
                <input
                  id="ship-postcode"
                  type="text"
                  inputMode="numeric"
                  value={form.postcode}
                  onChange={(e) => setForm((f) => ({ ...f, postcode: e.target.value }))}
                  placeholder="55188"
                  className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[14px] font-semibold tabular-nums text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="ship-city" className="text-[12px] font-semibold text-light-on-surface">
                  City
                </label>
                <input
                  id="ship-city"
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                  placeholder="City"
                  className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface focus:outline-none focus:ring-2 focus:ring-light-primary"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="ship-state" className="text-[12px] font-semibold text-light-on-surface">
                State
              </label>
              <BottomSheetSelectField
                id="ship-state"
                title="Select State"
                value={form.state}
                onChange={(val) => setForm((f) => ({ ...f, state: val }))}
                options={STATES.map((s) => ({
                  value: s.value,
                  label: s.label,
                }))}
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="ship-notes" className="text-[12px] font-semibold text-light-on-surface">
                Delivery Notes <span className="font-normal text-light-on-surface-variant">(Optional)</span>
              </label>
              <input
                id="ship-notes"
                type="text"
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Leave with lobby concierge if unavailable"
                className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
            </div>

            <label className="flex items-center gap-2 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isDefault}
                onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
                className="w-4 h-4 rounded border-light-outline accent-light-primary"
              />
              <span className="text-[12px] text-light-on-surface">Set as default shipping address</span>
            </label>
          </section>

          {error && (
            <div
              className="flex items-start gap-2 p-3 rounded-[12px] bg-light-error-container text-light-on-error-container"
              role="alert"
            >
              <AlertCircle className="w-[18px] h-[18px] shrink-0 mt-0.5" aria-hidden="true" />
              <span className="text-[12px]">
                Please complete Recipient Name, Phone Number, and Street Address.
              </span>
            </div>
          )}

          <button
            type="submit"
            className="hidden md:flex w-full items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container text-[15px] font-semibold transition-colors"
          >
            Save &amp; Use Address
          </button>
        </form>
    </div>
  );
}
