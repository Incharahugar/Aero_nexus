import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {AuthProvider} from './auth/AuthContext';
import {ProtectedRoute} from './components/ProtectedRoute';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <AuthProvider>
    <ProtectedRoute>
      <App />
    </ProtectedRoute>
  </AuthProvider>
);
