import { useEffect, useState, type ReactNode } from 'react';
import { Plane } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

interface ProtectedRouteProps {
  children: ReactNode;
}

export function ProtectedRoute({ children }: ProtectedRouteProps) {
  const { status } = useAuth();
  const [authView, setAuthView] = useState<'login' | 'register'>(() =>
    window.location.pathname === '/register' ? 'register' : 'login'
  );

  useEffect(() => {
    const handlePopState = () => {
      setAuthView(window.location.pathname === '/register' ? 'register' : 'login');
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (status === 'authenticated') {
      if (
        window.location.pathname === '/login' ||
        window.location.pathname === '/register'
      ) {
        window.history.replaceState(null, '', '/');
      }
    }
  }, [status]);

  const navigateTo = (view: 'login' | 'register') => {
    setAuthView(view);
    const targetPath = view === 'register' ? '/register' : '/login';
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  if (status === 'checking') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50">
        <div className="flex h-11 w-11 animate-pulse items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
          <Plane className="h-5 w-5" />
        </div>
        <p className="mt-3 text-sm font-medium text-slate-600">
          Verifying session...
        </p>
      </div>
    );
  }

  if (status !== 'authenticated') {
    if (authView === 'register') {
      return <RegisterPage onSwitchToLogin={() => navigateTo('login')} />;
    }
    return <LoginPage onSwitchToRegister={() => navigateTo('register')} />;
  }

  return <>{children}</>;
}
