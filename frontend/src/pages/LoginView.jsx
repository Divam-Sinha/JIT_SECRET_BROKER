import { useState } from 'react';
import { api, clearToken, setToken } from '../api/client';
import {
  AlertIcon,
  ArrowRightIcon,
  ClockIcon,
  DatabaseIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  LinkIcon,
  LockIcon,
  ShieldIcon,
  UserIcon,
} from '../components/Icons';

const PORTALS = {
  EMPLOYEE: {
    key: 'EMPLOYEE',
    label: 'Employee',
    roleHint: 'DEVELOPER · ACCESS REQUESTOR',
    heading: 'Employee Portal',
    subtitle: 'Request ticket-bound, short-lived PostgreSQL roles with zero standing passwords.',
    placeholder: 'dev@example.com',
    demoEmail: 'dev@example.com',
    buttonLabel: 'Enter Employee Workspace',
    footnote: 'Approved credentials are minted on demand and burned after a single reveal.',
    accentText: 'text-sky-200/90',
    accentBorder: 'border-sky-300/25',
    accentBg: 'bg-sky-300/[0.08]',
    dotClass: 'bg-sky-300 shadow-[0_0_10px_rgba(125,211,252,0.75)]',
    focusClass: 'focus:border-sky-300/45 focus:ring-sky-300/15',
    sliderClass: 'translate-x-0 bg-sky-300/[0.12] border-sky-200/25',
  },
  ADMIN: {
    key: 'ADMIN',
    label: 'Admin',
    roleHint: 'APPROVER · GOVERNANCE & AUDIT',
    heading: 'Admin Console',
    subtitle: 'Review incoming access tickets, terminate active leases, and verify audit integrity.',
    placeholder: 'admin@example.com',
    demoEmail: 'admin@example.com',
    buttonLabel: 'Enter Admin Console',
    footnote: 'Every approval, denial, and revocation is sealed into the SHA-256 hash chain.',
    accentText: 'text-emerald-200/90',
    accentBorder: 'border-emerald-300/25',
    accentBg: 'bg-emerald-300/[0.08]',
    dotClass: 'bg-emerald-300 shadow-[0_0_10px_rgba(110,231,183,0.75)]',
    focusClass: 'focus:border-emerald-300/45 focus:ring-emerald-300/15',
    sliderClass: 'translate-x-full bg-emerald-300/[0.12] border-emerald-200/25',
  },
};

const HIGHLIGHTS = [
  {
    icon: DatabaseIcon,
    index: '01',
    title: 'Ephemeral PostgreSQL Roles',
    detail: 'Temporary least-privilege accounts provisioned per ticket and reaped on expiry.',
  },
  {
    icon: ClockIcon,
    index: '02',
    title: 'Single-Use Secret Vault',
    detail: 'Passwords live in Redis with strict TTL and self-destruct on first read.',
  },
  {
    icon: LinkIcon,
    index: '03',
    title: 'Cryptographic Audit Ledger',
    detail: 'Append-only hash chaining makes tampering verifiable from genesis to head.',
  },
];

export default function LoginView({ onLogin }) {
  const [portal, setPortal] = useState('EMPLOYEE');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const active = PORTALS[portal];
  const isAdminPortal = portal === 'ADMIN';

  function switchPortal(nextPortal) {
    setPortal(nextPortal);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const data = await api.login(email.trim(), password);
      if (!data.token) {
        throw new Error('Authentication token missing from response.');
      }

      let user = data.user;
      if (!user) {
        setToken(data.token);
        const meData = await api.me();
        user = meData?.user || meData;
      }

      const role = String(user?.role || '').toUpperCase();
      const userIsAdmin = role === 'ADMIN';

      if (isAdminPortal && !userIsAdmin) {
        clearToken();
        throw new Error('This account does not hold Admin privileges. Switch to Employee.');
      }

      if (!isAdminPortal && userIsAdmin) {
        clearToken();
        throw new Error('This is an Admin account. Switch to Admin to sign in.');
      }

      setToken(data.token);
      if (onLogin) {
        onLogin(user);
      }
    } catch (err) {
      clearToken();
      setError(err.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main
      className={`cinema-stage ${isAdminPortal ? 'cinema-stage-admin' : ''} flex items-center justify-center px-5 py-10 sm:px-10`}
    >
      <div className="cinema-grain" aria-hidden="true" />
      <div className="cinema-vignette" aria-hidden="true" />

      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
        <div className="lg:col-span-6 space-y-8">
          <div className="flex items-center gap-3.5 animate-cinema-in">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center transition-colors duration-500 ${active.accentBg} ${active.accentBorder} ${active.accentText}`}
            >
              <ShieldIcon className="w-4 h-4" />
            </div>
            <div>
              <div className="cinema-title text-sm font-medium text-zinc-100">
                JIT Secret Broker
              </div>
              <div className="cinema-kicker text-zinc-500 mt-0.5">
                Access Control Plane
              </div>
            </div>
          </div>

          <div className="space-y-4 animate-cinema-in stagger-1">
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full border border-white/[0.08] bg-white/[0.025]">
              <span className={`w-1.5 h-1.5 rounded-full transition-all duration-500 ${active.dotClass}`} />
              <span className="cinema-kicker text-zinc-300">Zero Standing Privileges</span>
            </div>

            <h1 className="cinema-title text-3xl sm:text-5xl font-medium leading-[1.08] bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-transparent">
              Ephemeral database access, built for trust.
            </h1>

            <p className="text-sm sm:text-[15px] text-zinc-400 font-light leading-relaxed max-w-md">
              Replace static credentials with time-boxed PostgreSQL leases, dual-party approvals, and verifiable audit chains.
            </p>
          </div>

          <div className="hidden sm:grid gap-2.5 max-w-md animate-cinema-in stagger-2">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.index}
                  className="cinema-surface-subtle rounded-xl px-4 py-3.5 flex items-start gap-3.5"
                >
                  <div className="w-8 h-8 rounded-lg bg-white/[0.03] border border-white/[0.07] flex items-center justify-center text-zinc-300 shrink-0 mt-0.5">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-zinc-500">{item.index}</span>
                      <span className="cinema-title text-sm font-medium text-zinc-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 font-light mt-1 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 w-full max-w-[430px] mx-auto lg:ml-auto lg:mr-0 animate-cinema-in stagger-2">
          <div className="cinema-surface rounded-2xl p-6 sm:p-8">
            <div className="mb-6">
              <div className="cinema-kicker text-zinc-500 mb-3">Choose Identity Portal</div>

              <div className="relative grid grid-cols-2 p-1 rounded-xl bg-black/45 border border-white/[0.07]">
                <div
                  aria-hidden="true"
                  className={`absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-lg border transition-all duration-300 ease-out ${active.sliderClass}`}
                />

                <button
                  type="button"
                  onClick={() => switchPortal('EMPLOYEE')}
                  className={`relative z-10 flex flex-col items-start px-3.5 py-2.5 rounded-lg text-left transition-colors duration-300 cursor-pointer ${
                    !isAdminPortal ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                    <UserIcon className="w-3.5 h-3.5" />
                    Employee
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-0.5">Request leases</span>
                </button>

                <button
                  type="button"
                  onClick={() => switchPortal('ADMIN')}
                  className={`relative z-10 flex flex-col items-start px-3.5 py-2.5 rounded-lg text-left transition-colors duration-300 cursor-pointer ${
                    isAdminPortal ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                    <ShieldIcon className="w-3.5 h-3.5" />
                    Admin
                  </span>
                  <span className="text-[11px] text-zinc-400 mt-0.5">Approve & audit</span>
                </button>
              </div>
            </div>

            <div className="pb-5 mb-5 border-b border-white/[0.07]">
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center transition-colors duration-500 ${active.accentBg} ${active.accentBorder} ${active.accentText}`}
                >
                  {isAdminPortal ? <KeyIcon className="w-4 h-4" /> : <LockIcon className="w-4 h-4" />}
                </div>
                <div>
                  <h2 className="cinema-title text-lg font-medium text-white">{active.heading}</h2>
                  <div className={`cinema-kicker text-[10px] mt-0.5 transition-colors duration-500 ${active.accentText}`}>
                    {active.roleHint}
                  </div>
                </div>
              </div>
              <p className="text-xs text-zinc-400 font-light mt-3 leading-relaxed">
                {active.subtitle}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="email" className="text-xs font-medium text-zinc-300">
                    Work email
                  </label>
                  <button
                    type="button"
                    onClick={() => setEmail(active.demoEmail)}
                    className="font-mono text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                  >
                    Fill {active.demoEmail}
                  </button>
                </div>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={active.placeholder}
                  className={`w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 transition-all ${active.focusClass}`}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="password" className="text-xs font-medium text-zinc-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <>
                        <EyeOffIcon className="w-3.5 h-3.5" />
                        Hide
                      </>
                    ) : (
                      <>
                        <EyeIcon className="w-3.5 h-3.5" />
                        Show
                      </>
                    )}
                  </button>
                </div>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className={`w-full rounded-xl bg-black/45 border border-white/[0.09] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:ring-2 transition-all ${active.focusClass}`}
                />
              </div>

              {error && (
                <div className="flex items-start gap-2.5 text-xs text-rose-200/95 bg-rose-500/[0.09] border border-rose-400/25 rounded-xl px-3.5 py-2.5">
                  <AlertIcon className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="cinema-btn-sheen w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-100 hover:bg-white text-[#07090d] px-4 py-2.5 text-sm font-medium shadow-[0_12px_32px_-14px_rgba(255,255,255,0.45)] transition-all duration-200 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-zinc-900/25 border-t-zinc-900 animate-spin" />
                    Authenticating...
                  </>
                ) : (
                  <>
                    {active.buttonLabel}
                    <ArrowRightIcon className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <p className="text-[11px] text-zinc-500 font-light mt-6 pt-4 border-t border-white/[0.06] leading-relaxed">
              {active.footnote}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}