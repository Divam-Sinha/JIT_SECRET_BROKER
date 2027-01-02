import { useEffect, useState } from 'react';
import * as client from './api/client';
import { ShieldIcon } from './components/Icons';
import AdminView from './pages/AdminView';
import DeveloperView from './pages/DeveloperView';
import LoginView from './pages/LoginView';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      const hasToken =
        typeof client.getToken === 'function' ? Boolean(client.getToken()) : true;

      if (!hasToken) {
        if (active) {
          setCheckingSession(false);
        }
        return;
      }

      try {
        const data = await client.api.me();
        const resolvedUser = data?.user || data;
        if (active && resolvedUser && (resolvedUser.email || resolvedUser.role)) {
          setUser(resolvedUser);
        } else {
          client.clearToken();
        }
      } catch {
        client.clearToken();
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) {
          setCheckingSession(false);
        }
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, []);

  function handleLogin(authenticatedUser) {
    setUser(authenticatedUser);
  }

  function handleLogout() {
    client.clearToken();
    setUser(null);
  }

  if (checkingSession) {
    return (
      <main className="cinema-stage flex items-center justify-center px-6">
        <div className="cinema-grain" aria-hidden="true" />
        <div className="cinema-vignette" aria-hidden="true" />
        <div className="flex flex-col items-center gap-4 animate-cinema-in">
          <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/[0.1] text-zinc-200 flex items-center justify-center">
            <ShieldIcon className="w-5 h-5" />
          </div>
          <div className="text-center">
            <div className="cinema-title text-sm font-medium text-zinc-100">
              JIT Secret Broker
            </div>
            <div className="inline-flex items-center gap-2 mt-2">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-white/15 border-t-zinc-200 animate-spin" />
              <span className="cinema-kicker text-[10px] text-zinc-500">
                Verifying session
              </span>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  const isAdmin = String(user.role || '').toUpperCase() === 'ADMIN';

  if (isAdmin) {
    return <AdminView user={user} onLogout={handleLogout} />;
  }

  return <DeveloperView user={user} onLogout={handleLogout} />;
}