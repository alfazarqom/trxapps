import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Info,
  Loader2,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { loginWithPhone, lookupPhone, registerWithPhone } from '../../api/auth';
import type { UserProfile } from '../../types';
import { SelectBottomSheet } from '../ui/SelectBottomSheet';

const COUNTRY_CODES = [
  { value: '+60', label: '+60 MY', description: 'Malaysia' },
  { value: '+65', label: '+65 SG', description: 'Singapore' },
  { value: '+62', label: '+62 ID', description: 'Indonesia' },
  { value: '+66', label: '+66 TH', description: 'Thailand' },
];

/* ---------------------- Phone Number Lookup ---------------------- */
interface PhoneLookupPageProps {
  onRouteLogin: (fullPhone: string, countryCode: string) => void;
  onRouteRegister: (fullPhone: string, countryCode: string) => void;
  onBusyChange: (busy: boolean) => void;
}

export function PhoneLookupPage({
  onRouteLogin,
  onRouteRegister,
  onBusyChange,
}: PhoneLookupPageProps) {
  const [countryCode, setCountryCode] = useState('+60');
  const [countrySheetOpen, setCountrySheetOpen] = useState(false);
  const [rawPhone, setRawPhone] = useState('');
  const [resolvedPhone, setResolvedPhone] = useState('');
  const [status, setStatus] = useState<'idle' | 'error' | 'loading' | 'found' | 'new'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const activeCountry = COUNTRY_CODES.find((c) => c.value === countryCode) ?? COUNTRY_CODES[0];

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      setStatus('error');
      setErrorMsg(
        digits.length === 0
          ? 'Please enter your phone number to continue.'
          : 'Phone number must be between 9 and 12 digits.'
      );
      return;
    }

    const fallbackFullPhone = `${countryCode} ${rawPhone.trim()}`;
    setStatus('loading');
    setErrorMsg('');
    onBusyChange(true);

    try {
      const result = await lookupPhone(rawPhone.trim(), countryCode);
      const displayPhone = result.phoneDisplay || fallbackFullPhone;
      setResolvedPhone(displayPhone);
      if (result.exists) {
        setStatus('found');
        onBusyChange(false);
        window.setTimeout(() => onRouteLogin(displayPhone, countryCode), 350);
      } else {
        setStatus('new');
        onBusyChange(false);
        window.setTimeout(() => onRouteRegister(displayPhone, countryCode), 350);
      }
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to check phone number right now.'
      );
      onBusyChange(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto px-4 py-6 pb-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-light-primary">Step 1 of 2</span>
          <h1 className="text-[22px] md:text-[26px] leading-[28px] md:leading-[32px] font-bold text-light-on-surface text-balance">
            Enter your phone number
          </h1>
          <p className="text-[15px] leading-[21px] text-light-on-surface-variant text-pretty">
            PhoneNumberLookup will check if your number is already registered and route you automatically.
          </p>
        </div>

        <form
          id="pnl-phone-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-4 p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="phone-input" className="text-[12px] font-semibold text-light-on-surface">
              Mobile Number
            </label>

            <div className="flex items-stretch gap-2">
              <button
                type="button"
                aria-label="Country code"
                aria-haspopup="dialog"
                aria-expanded={countrySheetOpen}
                onClick={() => setCountrySheetOpen(true)}
                className="shrink-0 h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary inline-flex items-center gap-1.5 text-[14px] font-semibold tabular-nums text-light-on-surface transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-light-primary"
              >
                <span>{activeCountry.label}</span>
                <ChevronDown className="w-4 h-4 text-light-on-surface-variant" aria-hidden="true" />
              </button>

              <SelectBottomSheet
                open={countrySheetOpen}
                title="Select Country Code"
                value={countryCode}
                options={COUNTRY_CODES}
                onSelect={setCountryCode}
                onClose={() => setCountrySheetOpen(false)}
              />

              <input
                id="phone-input"
                type="tel"
                inputMode="numeric"
                autoComplete="tel-national"
                value={rawPhone}
                onChange={(e) => {
                  setRawPhone(e.target.value);
                  if (status === 'error') setStatus('idle');
                }}
                placeholder="12 345 6789"
                className={`min-w-0 flex-1 h-12 px-3 rounded-[12px] border bg-light-surface-container-lowest text-[14px] font-semibold tabular-nums text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary ${
                  status === 'error' ? 'border-light-error ring-1 ring-light-error' : 'border-light-outline-variant'
                }`}
              />
            </div>

            <p className="text-[12px] text-light-on-surface-variant">
              Enter 9 to 11 digits (e.g. 12 345 6789)
            </p>
          </div>

          {status === 'error' && (
            <div
              className="flex items-start gap-2 p-3 rounded-[12px] bg-light-error-container text-light-on-error-container"
              role="alert"
            >
              <AlertCircle className="w-[18px] h-[18px] shrink-0 mt-0.5" />
              <span className="text-[12px]">{errorMsg}</span>
            </div>
          )}

          {status === 'loading' && (
            <div
              className="flex items-center gap-2 p-3 rounded-[12px] bg-light-surface-container-low text-light-on-surface"
              role="status"
            >
              <Loader2 className="w-[18px] h-[18px] text-light-primary animate-spin shrink-0" />
              <span className="text-[12px] font-medium">Running PhoneNumberLookup...</span>
            </div>
          )}

          {(status === 'found' || status === 'new') && (
            <div
              className="flex items-center justify-between gap-2 p-3 rounded-[12px] bg-light-tertiary-container text-light-on-tertiary-container"
              role="status"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
                <span className="text-[12px] font-semibold truncate">
                  {status === 'found' ? 'Account found!' : 'New number!'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const fullPhone = resolvedPhone || `${countryCode} ${rawPhone.trim()}`;
                  if (status === 'found') onRouteLogin(fullPhone, countryCode);
                  else onRouteRegister(fullPhone, countryCode);
                }}
                className="text-[12px] font-semibold underline shrink-0"
              >
                {status === 'found' ? 'Go to Login →' : 'Go to Register →'}
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={status === 'loading'}
            className="hidden md:flex w-full items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
          >
            {status === 'loading' ? 'Checking...' : 'Continue'}
          </button>
        </form>
    </div>
  );
}

/* ---------------------- Login ---------------------- */
interface LoginPageProps {
  phone: string;
  countryCode?: string;
  onBack: () => void;
  onSuccess: (profile: UserProfile) => void;
  onBusyChange: (busy: boolean) => void;
}

export function LoginPage({
  phone,
  countryCode = '+60',
  onBack,
  onSuccess,
  onBusyChange,
}: LoginPageProps) {
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [forgotShown, setForgotShown] = useState(false);
  const [status, setStatus] = useState<'idle' | 'error' | 'loading' | 'success'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setForgotShown(false);
    if (password.length < 6) {
      setStatus('error');
      setErrorMsg(
        password.length === 0 ? 'Please enter your password.' : 'Password must be at least 6 characters.'
      );
      return;
    }
    setStatus('loading');
    setErrorMsg('');
    onBusyChange(true);

    try {
      const profile = await loginWithPhone(phone, countryCode, password);
      setStatus('success');
      onBusyChange(false);
      window.setTimeout(() => {
        onSuccess(profile);
      }, 250);
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to sign in. Please try again.'
      );
      onBusyChange(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto px-4 py-6 pb-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex self-start items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-tertiary-container text-light-on-tertiary-container">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-[12px] font-medium">Existing Account Found</span>
          </div>
          <h1 className="text-[22px] md:text-[26px] leading-[28px] md:leading-[32px] font-bold text-light-on-surface">
            Welcome Back
          </h1>
          <p className="text-[15px] leading-[21px] text-light-on-surface-variant">
            Enter your password to access your Apple TRX account.
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-[12px] bg-light-surface-container-lowest border border-light-outline-variant/60">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-[18px] h-[18px] text-light-primary shrink-0" />
            <span className="text-[14px] font-semibold text-light-on-surface tabular-nums truncate">
              {phone}
            </span>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="text-[12px] font-semibold text-light-primary hover:underline shrink-0"
          >
            Change
          </button>
        </div>

        <form
          id="pnl-login-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-4 p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-[12px] font-semibold text-light-on-surface">
                Password
              </label>
              <button
                type="button"
                onClick={() => setForgotShown(true)}
                className="text-[12px] font-medium text-light-primary hover:underline"
              >
                Forgot Password?
              </button>
            </div>
            <div className="relative flex items-center">
              <input
                id="login-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (status === 'error') setStatus('idle');
                }}
                placeholder="Enter your password"
                className={`w-full h-12 pl-3.5 pr-12 rounded-[12px] border bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary ${
                  status === 'error' ? 'border-light-error ring-1 ring-light-error' : 'border-light-outline-variant'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-1 inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant hover:text-light-on-surface"
              >
                {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {forgotShown && (
            <div className="flex items-start gap-2 p-3 rounded-[12px] bg-light-surface-container-low text-light-on-surface" role="status">
              <Info className="w-[18px] h-[18px] text-light-primary shrink-0 mt-0.5" />
              <span className="text-[12px] text-light-on-surface-variant">
                Password recovery link sent to your registered recovery email.
              </span>
            </div>
          )}

          {status === 'error' && (
            <div className="flex items-start gap-2 p-3 rounded-[12px] bg-light-error-container text-light-on-error-container" role="alert">
              <AlertCircle className="w-[18px] h-[18px] shrink-0 mt-0.5" />
              <span className="text-[12px]">{errorMsg}</span>
            </div>
          )}

          {status === 'loading' && (
            <div className="flex items-center gap-2 p-3 rounded-[12px] bg-light-surface-container-low text-light-on-surface" role="status">
              <Loader2 className="w-[18px] h-[18px] text-light-primary animate-spin shrink-0" />
              <span className="text-[12px] font-medium">Signing in...</span>
            </div>
          )}

          {status === 'success' && (
            <div className="flex items-center gap-2 p-3 rounded-[12px] bg-light-tertiary-container text-light-on-tertiary-container" role="status">
              <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[12px] font-semibold">Authenticated!</span>
            </div>
          )}

          <button
            type="submit"
            disabled={status === 'loading'}
            className="hidden md:flex w-full items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
          >
            {status === 'loading' ? 'Signing in...' : 'Login'}
          </button>
        </form>
    </div>
  );
}

/* ---------------------- Register ---------------------- */
interface RegisterPageProps {
  phone: string;
  countryCode?: string;
  onBack: () => void;
  onSuccess: (profile: UserProfile) => void;
  onBusyChange: (busy: boolean) => void;
}

export function RegisterPage({
  phone,
  countryCode = '+60',
  onBack,
  onSuccess,
  onBusyChange,
}: RegisterPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [status, setStatus] = useState<'idle' | 'error' | 'loading' | 'success'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      setStatus('error');
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (password.length < 6) {
      setStatus('error');
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setStatus('error');
      setErrorMsg('Passwords do not match. Please check again.');
      return;
    }

    setStatus('loading');
    setErrorMsg('');
    onBusyChange(true);

    try {
      const profile = await registerWithPhone({
        phone,
        countryCode,
        fullName: name.trim(),
        email: email.trim(),
        password,
      });
      setStatus('success');
      onBusyChange(false);
      window.setTimeout(() => {
        onSuccess(profile);
      }, 250);
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to create account. Please try again.'
      );
      onBusyChange(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto px-4 py-6 pb-8 flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex self-start items-center gap-1.5 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant/60 text-light-primary">
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-[12px] font-medium">New Number Detected</span>
          </div>
          <h1 className="text-[22px] md:text-[26px] leading-[28px] md:leading-[32px] font-bold text-light-on-surface">
            Create your account
          </h1>
          <p className="text-[15px] leading-[21px] text-light-on-surface-variant">
            Complete your profile and set a password to finish signing up.
          </p>
        </div>

        <form
          id="pnl-register-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex flex-col gap-3.5 p-4 md:p-5 rounded-[16px] bg-light-surface-container-lowest shadow-card"
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="reg-name" className="text-[12px] font-semibold text-light-on-surface">
              Full Name
            </label>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label htmlFor="reg-phone" className="text-[12px] font-semibold text-light-on-surface">
                Phone Number
              </label>
              <button
                type="button"
                onClick={onBack}
                className="text-[12px] font-medium text-light-primary hover:underline"
              >
                Change
              </button>
            </div>
            <input
              id="reg-phone"
              type="tel"
              value={phone}
              readOnly
              className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-low text-[14px] font-semibold tabular-nums text-light-on-surface focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="reg-email" className="text-[12px] font-semibold text-light-on-surface">
              Email <span className="font-normal text-light-on-surface-variant">(Optional)</span>
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.my"
              className="h-12 px-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="reg-password" className="text-[12px] font-semibold text-light-on-surface">
              Password
            </label>
            <div className="relative flex items-center">
              <input
                id="reg-password"
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full h-12 pl-3 pr-12 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-1 inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant hover:text-light-on-surface"
              >
                {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="reg-confirm" className="text-[12px] font-semibold text-light-on-surface">
              Confirm Password
            </label>
            <div className="relative flex items-center">
              <input
                id="reg-confirm"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Re-enter password"
                className="w-full h-12 pl-3 pr-12 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest text-[15px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-light-primary"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                className="absolute right-1 inline-flex items-center justify-center w-11 h-11 rounded-full text-light-on-surface-variant hover:text-light-on-surface"
              >
                {showConfirm ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {status === 'error' && (
            <div className="flex items-start gap-2 p-3 rounded-[12px] bg-light-error-container text-light-on-error-container" role="alert">
              <AlertCircle className="w-[18px] h-[18px] shrink-0 mt-0.5" />
              <span className="text-[12px]">{errorMsg}</span>
            </div>
          )}

          {status === 'loading' && (
            <div className="flex items-center gap-2 p-3 rounded-[12px] bg-light-surface-container-low text-light-on-surface" role="status">
              <Loader2 className="w-[18px] h-[18px] text-light-primary animate-spin shrink-0" />
              <span className="text-[12px] font-medium">Creating your account...</span>
            </div>
          )}

          {status === 'success' && (
            <div className="flex items-center gap-2 p-3 rounded-[12px] bg-light-tertiary-container text-light-on-tertiary-container" role="status">
              <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
              <span className="text-[12px] font-semibold">Account created!</span>
            </div>
          )}

          <button
            type="submit"
            disabled={status === 'loading'}
            className="hidden md:flex w-full items-center justify-center min-h-[48px] px-5 py-3 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container disabled:opacity-70 text-[15px] font-semibold transition-colors"
          >
            {status === 'loading' ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>
    </div>
  );
}
