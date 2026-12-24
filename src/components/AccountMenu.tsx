import { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogIn, LogOut, Shield, User, WifiOff } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';

interface AccountMenuProps {
  onOpenAuthModal: () => void;
  onOpenUsersModal: () => void;
  onNotice?: (message: string) => void;
}

export function AccountMenu({
  onOpenAuthModal,
  onOpenUsersModal,
  onNotice,
}: AccountMenuProps) {
  const { user, status, logout, hasRole } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  if (status === 'checking') {
    return (
      <button
        type="button"
        onClick={onOpenAuthModal}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-400"
      >
        <User className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Account</span>
      </button>
    );
  }

  if (status === 'backend_unavailable') {
    return (
      <button
        type="button"
        onClick={onOpenAuthModal}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        title="Flask auth backend not connected — AeroNexus is operating in Local Mode"
      >
        <WifiOff className="h-3.5 w-3.5 text-slate-400" />
        <span className="whitespace-nowrap">Local Mode</span>
      </button>
    );
  }

  if (!user) {
    return (
      <button
        type="button"
        onClick={onOpenAuthModal}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900"
      >
        <LogIn className="h-3.5 w-3.5" />
        <span className="whitespace-nowrap">Sign In</span>
      </button>
    );
  }

  const handleSignOut = async () => {
    setMenuOpen(false);
    await logout();
    onNotice?.('Signed out.');
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        aria-expanded={menuOpen}
        aria-haspopup="menu"
      >
        <User className="h-3.5 w-3.5 text-slate-500" />
        <span className="hidden max-w-[120px] truncate sm:inline">{user.fullName}</span>
        <span className="text-[10px] font-semibold tracking-wide text-slate-500">
          {user.role}
        </span>
        <ChevronDown className="h-3 w-3 text-slate-400" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-1.5 w-52 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="truncate text-xs font-semibold text-slate-900">{user.fullName}</p>
            <p className="truncate text-[11px] text-slate-500">{user.email}</p>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onOpenAuthModal();
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
          >
            <User className="h-3.5 w-3.5 text-slate-400" />
            Account &amp; Password
          </button>

          {hasRole('ADMIN') && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenUsersModal();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-50"
            >
              <Shield className="h-3.5 w-3.5 text-slate-400" />
              Manage Users
            </button>
          )}

          <div className="my-1 border-t border-slate-100" />

          <button
            type="button"
            role="menuitem"
            onClick={() => void handleSignOut()}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-rose-700 hover:bg-rose-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
