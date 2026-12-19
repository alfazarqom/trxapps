import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export interface SelectSheetOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  meta?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

interface SelectBottomSheetProps<T extends string = string> {
  open: boolean;
  title: string;
  subtitle?: string;
  value: T;
  options: Array<SelectSheetOption<T>>;
  onSelect: (value: T) => void;
  onClose: () => void;
}

export function SelectBottomSheet<T extends string = string>({
  open,
  title,
  subtitle,
  value,
  options,
  onSelect,
  onClose,
}: SelectBottomSheetProps<T>) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end md:items-center justify-center bg-black/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-md bg-light-surface-container-lowest text-light-on-surface rounded-t-[24px] md:rounded-[24px] shadow-xl flex flex-col max-h-[82vh] overflow-hidden"
      >
        {/* Mobile Drag Handle */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-light-outline-variant" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 pt-2 pb-3 border-b border-light-outline-variant shrink-0">
          <div className="min-w-0 flex flex-col gap-0.5">
            <h2 className="text-[16px] font-semibold text-light-on-surface truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[12px] text-light-on-surface-variant">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-light-on-surface-variant hover:bg-light-surface-container hover:text-light-on-surface shrink-0 transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Options List */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar p-3 flex flex-col gap-2">
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={opt.disabled}
                onClick={() => {
                  onSelect(opt.value);
                  onClose();
                }}
                className={`w-full p-3.5 rounded-[14px] flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${
                  selected
                    ? 'border-2 border-light-primary bg-light-surface-container-low'
                    : 'border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {opt.icon && (
                    <div className="shrink-0 text-light-on-surface">{opt.icon}</div>
                  )}
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <span className="text-[14px] font-semibold text-light-on-surface truncate">
                      {opt.label}
                    </span>
                    {opt.description && (
                      <span className="text-[12px] text-light-on-surface-variant leading-[16px]">
                        {opt.description}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {opt.meta && (
                    <span className="text-[12px] font-semibold text-light-on-surface-variant tabular-nums">
                      {opt.meta}
                    </span>
                  )}
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                      selected
                        ? 'bg-light-primary text-light-on-primary'
                        : 'border border-light-outline-variant'
                    }`}
                    aria-hidden="true"
                  >
                    {selected && <Check className="w-3.5 h-3.5" strokeWidth={2.5} />}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface BottomSheetSelectFieldProps<T extends string = string> {
  id?: string;
  ariaLabel?: string;
  title: string;
  subtitle?: string;
  value: T;
  options: Array<SelectSheetOption<T>>;
  onChange: (value: T) => void;
  placeholder?: string;
  className?: string;
}

export function BottomSheetSelectField<T extends string = string>({
  id,
  ariaLabel,
  title,
  subtitle,
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  className = '',
}: BottomSheetSelectFieldProps<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find((opt) => opt.value === value);

  return (
    <>
      <button
        id={id}
        type="button"
        aria-label={ariaLabel ?? title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary flex items-center justify-between gap-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary ${className}`}
      >
        <div className="min-w-0 flex items-center gap-2.5 flex-1">
          {selected?.icon && (
            <span className="shrink-0 text-light-on-surface">{selected.icon}</span>
          )}
          <div className="min-w-0 flex flex-col">
            <span className="text-[14px] font-medium text-light-on-surface truncate">
              {selected?.label ?? placeholder}
            </span>
            {selected?.description && (
              <span className="text-[11px] text-light-on-surface-variant truncate">
                {selected.description}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {selected?.meta && (
            <span className="text-[12px] font-semibold text-light-on-surface-variant tabular-nums">
              {selected.meta}
            </span>
          )}
          <ChevronDown className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
        </div>
      </button>

      <SelectBottomSheet
        open={open}
        title={title}
        subtitle={subtitle}
        value={value}
        options={options}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
