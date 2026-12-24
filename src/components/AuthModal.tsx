import { useEffect, useState, type FormEvent } from 'react';
import { Database, Lock, RefreshCw, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { backendApi, type DashboardSummaryResponse } from '../lib/backendApi';

interface AuthModalProps {
  isOpen: boolean;
  initialTab?: 'login' | 'register';
  onClose: () => void;
  onNotice?: (message: string) => void;
}

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Administrator',
  OPERATOR: 'Operations Staff',
  VIEWER: 'Viewer (Read-Only)',
};

export function AuthModal({
  isOpen,
  initialTab = 'login',
  onClose,
  onNotice,
}: AuthModalProps) {
  const {
    user,
    status,
    backendBaseUrl,
    refreshSession,
    login,
    register,
    logout,
    changePassword,
  } = useAuth();

  const [tab, setTab] = useState<'login' | 'register'>(initialTab);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [summary, setSummary] = useState<DashboardSummaryResponse['counts'] | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setError(null);
      setSuccess(null);
      setPassword('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !user) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    void backendApi.getDashboardSummary().then((res) => {
      if (!cancelled && res.ok) {
        setSummary(res.data.counts);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleRetryBackend = async () => {
    setRetrying(true);
    setError(null);
    await refreshSession();
    setRetrying(false);
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!email.trim() || !password) {
      setError('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    const result = await login(email.trim(), password);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPassword('');
    onNotice?.(`Signed in as ${result.user?.fullName ?? email.trim()}.`);
    onClose();
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!email.trim()) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters with uppercase, lowercase, and a number.');
      return;
    }

    setSubmitting(true);
    const result = await register(fullName.trim(), email.trim(), password);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setPassword('');
    onNotice?.(`Account created for ${result.user?.fullName ?? fullName.trim()}.`);
    onClose();
  };

  const handlePasswordChangeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!currentPassword) {
      setError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    const result = await changePassword(currentPassword, newPassword);
    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setSuccess('Your password has been updated and your session was refreshed.');
  };

  const handleLogout = async () => {
    setSubmitting(true);
    setError(null);
    await logout();
    setSubmitting(false);
    onNotice?.('Signed out.');
    onClose();
  };

  const isOffline = status === 'backend_unavailable';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            {user ? (
              <UserCheck className="h-4 w-4 text-slate-700" />
            ) : (
              <Lock className="h-4 w-4 text-slate-700" />
            )}
            <h2
              id="auth-modal-title"
              className="text-sm font-semibold text-slate-900"
            >
              {user ? 'Account & Security' : 'AeroNexus Backend Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close account modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {user ? (
            <div className="space-y-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {user.fullName}
                    </p>
                    <p className="truncate text-xs text-slate-500">{user.email}</p>
                  </div>
                  <span className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold tracking-wide text-slate-700">
                    {user.role}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  Access level: {ROLE_LABELS[user.role] ?? user.role}
                </p>
                {summary && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600 tabular-nums">
                    <Database className="h-3 w-3 text-slate-400" />
                    Flask DB: {summary.airports} airports, {summary.flights} flights,{' '}
                    {summary.disruptions} disruptions
                  </p>
                )}
              </div>

              <form onSubmit={handlePasswordChangeSubmit} className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Change Password
                </h3>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Current Password
                  </label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    New Password
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars, upper, lower, number"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                    required
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                    required
                  />
                </div>

                {error && (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </p>
                )}

                {success && (
                  <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                    {success}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={submitting}
                    className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                  >
                    Sign Out
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {submitting ? 'Updating...' : 'Update Password'}
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-4">
              {isOffline && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                  <p className="font-semibold">Running in Local Mode</p>
                  <p className="mt-1 leading-relaxed text-amber-800">
                    The Flask authentication server is not reachable right now
                    {backendBaseUrl ? ` (${backendBaseUrl})` : ' (same-origin preview)'}. All
                    AeroNexus pages and local browser data continue working normally. Configure
                    your Flask URL under OpenSky Network settings when running locally in VS Code.
                  </p>
                  <button
                    type="button"
                    onClick={handleRetryBackend}
                    disabled={retrying}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${retrying ? 'animate-spin' : ''}`} />
                    {retrying ? 'Checking...' : 'Retry Connection'}
                  </button>
                </div>
              )}

              <div className="flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setError(null);
                  }}
                  className={`flex-1 rounded px-3 py-1.5 text-xs font-medium transition ${
                    tab === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setError(null);
                  }}
                  className={`flex-1 rounded px-3 py-1.5 text-xs font-medium transition ${
                    tab === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {tab === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Email Address
                    </label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="operator@aeronexus.local"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                      required
                    />
                  </div>

                  {error && (
                    <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || isOffline}
                    className="w-full rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Full Name
                    </label>
                    <input
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Jordan Rivera"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Email Address
                    </label>
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jordan@aeronexus.local"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Password
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, number"
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                      required
                    />
                  </div>

                  <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                    New accounts start with the read-only VIEWER role. An ADMIN can elevate access
                    later.
                  </p>

                  {error && (
                    <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || isOffline}
                    className="w-full rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? 'Creating account...' : 'Create Account'}
                  </button>
                </form>
              )}

              <p className="border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                Authentication uses signed JWT Bearer tokens kept strictly in memory (with
                HTTP-only cookie &amp; CSRF fallback). Tokens are revoked server-side on sign-out,
                password change, or role update.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
