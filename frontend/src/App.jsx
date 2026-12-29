import { useEffect, useState } from 'react';
import { api, clearToken, getToken } from './api/client';
import LoginView from './pages/LoginView';
import DeveloperView from './pages/DeveloperView';
import AdminView from './pages/AdminView';

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(() => Boolean(getToken()));

  useEffect(() => {
    const token = getToken();
    if (!token) {
      return undefined;
    }

    let active = true;

    api
      .me()
      .then((data) => {
        if (!active) return;
        const nextUser = data?.user || data;
        if (nextUser && (nextUser.id || nextUser.email || nextUser.role)) {
          setUser(nextUser);
        } else {
          clearToken();
          setUser(null);
        }
      })
      .catch(() => {
        if (!active) return;
        clearToken();
        setUser(null);
      })
      .finally(() => {
        if (active) {
          setCheckingSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  function handleLogin(loggedInUser) {
    setUser(loggedInUser);
  }

  function handleLogout() {
    clearToken();
    setUser(null);
  }

  if (checkingSession) {
    return (
      <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <p className="text-sm text-slate-500">Checking session...</p>
      </main>
    );
  }

  if (!user) {
    return <LoginView onLogin={handleLogin} />;
  }

  if (String(user.role || '').toUpperCase() === 'ADMIN') {
    return <AdminView user={user} onLogout={handleLogout} />;
  }

  return <DeveloperView user={user} onLogout={handleLogout} />;
}