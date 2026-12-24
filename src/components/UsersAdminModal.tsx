import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Shield, X } from 'lucide-react';
import { useAuth, type AuthUser, type UserRole } from '../auth/AuthContext';

interface UsersAdminModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
}

const ROLE_OPTIONS: UserRole[] = ['ADMIN', 'OPERATOR', 'VIEWER'];

export function UsersAdminModal({ isOpen, onClose, onNotice }: UsersAdminModalProps) {
  const { user: currentUser, listUsers, updateUser } = useAuth();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await listUsers();
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setUsers(result.users);
  }, [listUsers]);

  useEffect(() => {
    if (isOpen) {
      void loadUsers();
    }
  }, [isOpen, loadUsers]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleUpdate = async (
    target: AuthUser,
    updates: { role?: UserRole; isActive?: boolean }
  ) => {
    setSavingId(target.id);
    setError(null);
    const result = await updateUser(target.id, updates);
    setSavingId(null);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setUsers((prev) => prev.map((item) => (item.id === target.id ? result.user : item)));
    onNotice?.(`Updated access settings for ${result.user.fullName}.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="users-admin-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Shield className="h-4 w-4 text-slate-700" />
            <div>
              <h2
                id="users-admin-modal-title"
                className="text-sm font-semibold text-slate-900"
              >
                User Access Management
              </h2>
              <p className="text-[11px] text-slate-500">
                Assign ADMIN, OPERATOR, or VIEWER roles and manage account status.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={loading}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60"
              aria-label="Refresh users"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close user management modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {error && (
            <p className="mb-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          {loading && users.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Loading user accounts...</p>
          ) : users.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No user accounts found.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-3.5 py-2.5">User</th>
                    <th className="px-3.5 py-2.5">Role</th>
                    <th className="px-3.5 py-2.5">Status</th>
                    <th className="px-3.5 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((entry) => {
                    const isSelf = currentUser?.id === entry.id;
                    const busy = savingId === entry.id;
                    return (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5">
                          <p className="font-medium text-slate-900">
                            {entry.fullName}
                            {isSelf && (
                              <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                                (you)
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">{entry.email}</p>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <select
                            value={entry.role}
                            disabled={isSelf || busy}
                            onChange={(e) =>
                              void handleUpdate(entry, {
                                role: e.target.value as UserRole,
                              })
                            }
                            aria-label={`Role for ${entry.email}`}
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 disabled:bg-slate-100 disabled:text-slate-500"
                          >
                            {ROLE_OPTIONS.map((roleOpt) => (
                              <option key={roleOpt} value={roleOpt}>
                                {roleOpt}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`text-xs font-medium ${
                              entry.isActive ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {entry.isActive ? 'Active' : 'Disabled'}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSelf || busy}
                            onClick={() =>
                              void handleUpdate(entry, { isActive: !entry.isActive })
                            }
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {entry.isActive ? 'Disable' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
