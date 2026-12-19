import { useState } from 'react';
import { Package } from 'lucide-react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  dark?: boolean;
}

export function SafeImage({ src, alt, className = '', fallbackLabel, dark = false }: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center gap-2 p-3 text-center ${
          dark
            ? 'bg-dark-surface-container text-dark-on-surface-variant'
            : 'bg-light-surface-container-low text-light-on-surface-variant'
        } ${className}`}
      >
        <Package className="w-6 h-6 opacity-60" strokeWidth={1.6} aria-hidden="true" />
        {fallbackLabel && (
          <span className="text-xs font-medium leading-tight opacity-80 line-clamp-2">{fallbackLabel}</span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function Price({ amount, className = '' }: { amount: number; className?: string }) {
  return (
    <span className={`tabular-nums ${className}`}>
      <span className="text-[0.72em] font-medium mr-0.5">RM</span>
      {amount.toLocaleString('en-MY')}
    </span>
  );
}
