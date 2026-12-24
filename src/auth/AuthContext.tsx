import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  apiRequest,
  clearAuthTokens,
  setAccessToken,
  setCsrfToken,
  type ApiErrorResult,
} from '../lib/apiClient';
import { getConfiguredBackendBaseUrl } from '../lib/openskyApi';

export type UserRole = 'ADMIN' | 'OPERATOR' | 'VIEWER';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export type AuthStatus =
  | 'checking'
  | 'authenticated'
  | 'unauthenticated'
  | 'backend_unavailable';

interface AuthPayload {
  ok: true;
  user: AuthUser;
  accessToken?: string;
  tokenType?: string;
  expiresInSeconds?: number;
  csrfToken?: string;
  authMethod?: 'jwt' | 'cookie';
  message?: string;
}

interface UsersListPayload {
  ok: true;
  users: AuthUser[];
}

interface UserUpdatePayload {
  ok: true;
  user: AuthUser;
  message?: string;
}

export type AuthActionResult =
  | { ok: true; message?: string; user?: AuthUser }
  | {
      ok: false;
      error: string;
      code?: string;
      retryAfterSeconds?: number;
      backendUnavailable?: boolean;
    };

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  authMethod: 'jwt' | 'cookie' | null;
  backendBaseUrl: string;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthActionResult>;
  register: (fullName: string, email: string, password: string) => Promise<AuthActionResult>;
  logout: () => Promise<AuthActionResult>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthActionResult>;
  listUsers: () => Promise<{ ok: true; users: AuthUser[] } | ApiErrorResult>;
  updateUser: (
    userId: string,
    updates: { role?: UserRole; isActive?: boolean }
  ) => Promise<{ ok: true; user: AuthUser } | ApiErrorResult>;
  hasRole: (...roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [authMethod, setAuthMethod] = useState<'jwt' | 'cookie' | null>(null);
  const [backendBaseUrl, setBackendBaseUrl] = useState<string>(() =>
    getConfiguredBackendBaseUrl()
  );

  const refreshSession = useCallback(async () => {
    setBackendBaseUrl(getConfiguredBackendBaseUrl());
    const result = await apiRequest<AuthPayload>('/api/auth/me', {
      method: 'GET',
      timeoutMs: 3500,
    });

    if (result.ok && result.data?.user) {
      if (result.data.accessToken) {
        setAccessToken(result.data.accessToken);
      }
      if (result.data.csrfToken !== undefined) {
        setCsrfToken(result.data.csrfToken ?? null);
      }
      setAuthMethod(result.data.authMethod ?? null);
      setUser(result.data.user);
      setStatus('authenticated');
      return;
    }

    clearAuthTokens();
    setAuthMethod(null);
    setUser(null);

    if (!result.ok && result.backendUnavailable) {
      setStatus('backend_unavailable');
    } else {
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      setBackendBaseUrl(getConfiguredBackendBaseUrl());
      const result = await apiRequest<AuthPayload>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });

      if (!result.ok) {
        if (result.backendUnavailable) {
          setStatus('backend_unavailable');
        }
        return {
          ok: false,
          error: result.error,
          code: result.code,
          retryAfterSeconds: result.retryAfterSeconds,
          backendUnavailable: result.backendUnavailable,
        };
      }

      setAccessToken(result.data.accessToken ?? null);
      setCsrfToken(result.data.csrfToken ?? null);
      setAuthMethod(result.data.accessToken ? 'jwt' : 'cookie');
      setUser(result.data.user);
      setStatus('authenticated');
      return {
        ok: true,
        user: result.data.user,
        message: result.data.message ?? 'Signed in successfully.',
      };
    },
    []
  );

  const register = useCallback(
    async (
      fullName: string,
      email: string,
      password: string
    ): Promise<AuthActionResult> => {
      setBackendBaseUrl(getConfiguredBackendBaseUrl());
      const result = await apiRequest<AuthPayload>('/api/auth/register', {
        method: 'POST',
        body: { fullName, email, password },
      });

      if (!result.ok) {
        if (result.backendUnavailable) {
          setStatus('backend_unavailable');
        }
        return {
          ok: false,
          error: result.error,
          code: result.code,
          backendUnavailable: result.backendUnavailable,
        };
      }

      setAccessToken(result.data.accessToken ?? null);
      setCsrfToken(result.data.csrfToken ?? null);
      setAuthMethod(result.data.accessToken ? 'jwt' : 'cookie');
      setUser(result.data.user);
      setStatus('authenticated');
      return {
        ok: true,
        user: result.data.user,
        message: result.data.message ?? 'Account created successfully.',
      };
    },
    []
  );

  const logout = useCallback(async (): Promise<AuthActionResult> => {
    const result = await apiRequest<{ ok: true; message?: string }>('/api/auth/logout', {
      method: 'POST',
    });

    clearAuthTokens();
    setAuthMethod(null);
    setUser(null);

    if (!result.ok) {
      if (result.backendUnavailable) {
        setStatus('backend_unavailable');
      } else {
        setStatus('unauthenticated');
      }
      return {
        ok: false,
        error: result.error,
        code: result.code,
        backendUnavailable: result.backendUnavailable,
      };
    }

    setStatus('unauthenticated');
    return { ok: true, message: result.data.message ?? 'Signed out successfully.' };
  }, []);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthActionResult> => {
      const result = await apiRequest<AuthPayload>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });

      if (!result.ok) {
        return {
          ok: false,
          error: result.error,
          code: result.code,
          backendUnavailable: result.backendUnavailable,
        };
      }

      if (result.data.accessToken !== undefined) {
        setAccessToken(result.data.accessToken ?? null);
      }
      setCsrfToken(result.data.csrfToken ?? null);
      setAuthMethod(result.data.accessToken ? 'jwt' : 'cookie');
      setUser(result.data.user);
      return {
        ok: true,
        user: result.data.user,
        message: result.data.message ?? 'Password updated successfully.',
      };
    },
    []
  );

  const listUsers = useCallback(async () => {
    const result = await apiRequest<UsersListPayload>('/api/auth/users', {
      method: 'GET',
    });
    if (!result.ok) return result;
    return { ok: true as const, users: result.data.users };
  }, []);

  const updateUser = useCallback(
    async (userId: string, updates: { role?: UserRole; isActive?: boolean }) => {
      const result = await apiRequest<UserUpdatePayload>(
        `/api/auth/users/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          body: updates,
        }
      );
      if (!result.ok) return result;
      return { ok: true as const, user: result.data.user };
    },
    []
  );

  const hasRole = useCallback(
    (...roles: UserRole[]) => {
      if (!user) return false;
      return roles.includes(user.role);
    },
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      authMethod,
      backendBaseUrl,
      refreshSession,
      login,
      register,
      logout,
      changePassword,
      listUsers,
      updateUser,
      hasRole,
    }),
    [
      user,
      status,
      authMethod,
      backendBaseUrl,
      refreshSession,
      login,
      register,
      logout,
      changePassword,
      listUsers,
      updateUser,
      hasRole,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
