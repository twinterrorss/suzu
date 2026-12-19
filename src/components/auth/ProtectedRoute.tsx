
import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/auth';
import { useDemoMode } from '@/contexts/demo';
import { demoEnabled } from '@/lib/demo';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { user, loading } = useAuth();
  // A link to ?demo=1 inside the app (the landing's «Посмотреть демо») renders this route before
  // DemoModeProvider sees the parameter, so the address itself counts too.
  const isDemo = useDemoMode().isDemo || demoEnabled();

  if (loading && !isDemo) {
    return <div className="flex items-center justify-center min-h-screen">Загрузка...</div>;
  }

  // In demo mode, let anyone see content without auth
  if (!user && !isDemo) {
    return <Navigate to="/signin" replace />;
  }

  if (user && !user.email_confirmed_at && !isDemo) return <Navigate to="/verify-email" replace />;
  return <>{children}</>;
};

export default ProtectedRoute;
