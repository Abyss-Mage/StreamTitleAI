'use client';

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import { onAuthStateChanged, User, signOut } from 'firebase/auth';
import { auth } from '@/firebase'; // Ensure this path matches your file structure
import axios from 'axios';
import { exchangeToken } from '@/lib/api';

interface AuthContextType {
  user: User | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true });

export const useAuth = () => useContext(AuthContext);

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverDown, setServerDown] = useState(false);

  const connect = useCallback(async (firebaseUser: User | null) => {
    // Pages wait until the API token is there, otherwise the dashboard sends a fresh login back to /login.
    setLoading(true);
    setServerDown(false);
    localStorage.removeItem('apiToken');
    let signedIn: User | null = null;
    if (firebaseUser) {
      try {
        await exchangeToken();
        signedIn = firebaseUser;
      } catch (error) {
        console.error('Token Exchange Failed:', error);
        if (axios.isAxiosError(error) && error.response?.status === 401) {
          await signOut(auth); // the login itself is refused
        } else {
          setServerDown(true); // our server's problem: keep the login and offer another try
        }
      }
    }
    if (auth.currentUser !== firebaseUser) return; // a newer login or logout is already being handled
    setUser(signedIn);
    setLoading(false);
  }, []);

  useEffect(() => onAuthStateChanged(auth, connect), [connect]);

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
        <p className="text-slate-400">You are still signed in. Please try again in a moment.</p>
        <div className="flex gap-3">
          <button onClick={() => connect(auth.currentUser)} className="px-6 py-3 bg-primary text-white font-bold rounded-xl">Try again</button>
          <button onClick={() => signOut(auth)} className="px-6 py-3 border border-border text-slate-300 font-bold rounded-xl">Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {content}
    </AuthContext.Provider>
  );
}
