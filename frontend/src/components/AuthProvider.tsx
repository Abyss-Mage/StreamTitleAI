'use client';

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import axios from 'axios';
import { api, SESSION_ENDED } from '@/lib/api';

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
    connect();
    const signedOut = () => setUser(null);
    window.addEventListener(SESSION_ENDED, signedOut);
    return () => window.removeEventListener(SESSION_ENDED, signedOut);
  }, [connect]);

  let content = children;
  if (loading) {
    content = (
      <div role="status" aria-label="Loading" className="flex min-h-screen items-center justify-center bg-[var(--bg-color)]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-violet-600"></div>
      </div>
    );
  } else if (serverDown) {
    content = (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 p-4 text-center bg-[var(--bg-color)]">
        <h1 className="text-xl font-bold text-slate-100">We can&apos;t reach the server</h1>
        <p className="text-slate-400">Please try again in a moment.</p>
        <button onClick={() => { setLoading(true); connect(); }} className="px-6 py-3 bg-primary text-white font-bold rounded-xl">Try again</button>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, loading, setUser }}>
      {content}
    </AuthContext.Provider>
  );
}
