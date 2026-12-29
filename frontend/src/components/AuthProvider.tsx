'use client';

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import axios from 'axios';
import { api, SESSION_ENDED } from '@/lib/api';
import Mark from '@/components/ui/Mark';

interface User {
  uid: string;
  email: string;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, setUser: () => {} });

export const useAuth = () => useContext(AuthContext);

// Asks the server who is signed in. null: nobody.
async function fetchUser(): Promise<User | null> {
  try {
    return (await api.get<User>('/auth/me', { timeout: 30_000 })).data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) return null;
    throw error;
  }
}

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverDown, setServerDown] = useState(false);

  const connect = useCallback(() => fetchUser()
    .then((found) => { setUser(found); setServerDown(false); })
    .catch((error) => { console.error(error); setServerDown(true); })
    .finally(() => setLoading(false)), []);

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark'; // chosen in the menu
    connect();
    const signedOut = () => setUser(null);
    window.addEventListener(SESSION_ENDED, signedOut);
    return () => window.removeEventListener(SESSION_ENDED, signedOut);
  }, [connect]);

  let content = children;
  if (loading) {
    content = (
      <div role="status" aria-label="Loading" className="grid min-h-dvh place-items-center">
        <div className="animate-pulse"><Mark size={48} /></div>
      </div>
    );
  } else if (serverDown) {
    content = (
      <div role="alert" className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-5 p-6">
        <Mark size={40} />
        <h1 className="title">We can&apos;t reach the server</h1>
        <p className="text-ink-soft">Your saved work is safe. Please try again in a moment.</p>
        <button onClick={() => { setLoading(true); connect(); }} className="btn btn-main">Try again</button>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, loading, setUser }}>
      {content}
    </AuthContext.Provider>
  );
}
