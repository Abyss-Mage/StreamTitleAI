'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { Mail, Lock, LogIn, Monitor, AlertCircle, CheckCircle } from 'react-feather';

type Mode = 'login' | 'signup' | 'forgot' | 'reset';

const BUTTON: Record<Mode, string> = { login: 'Login', signup: 'Create Account', forgot: 'Send Reset Link', reset: 'Save New Password' };

const LINK_ERRORS: Record<string, string> = {
  google: 'Google sign-in did not work. Please try again.',
  google_off: 'Google sign-in is not set up on this server.',
};

export default function LoginPage() {
  // Mailed links and the way back from Google end in #verify=..., #reset=... or #error=...
  const [link] = useState(() => new URLSearchParams(window.location.hash.slice(1))); // only rendered in the browser, see AuthProvider
  const [mode, setMode] = useState<Mode>(link.get('reset') ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(() => (link.get('error') ? LINK_ERRORS[link.get('error')!] || LINK_ERRORS.google : ''));
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const linkHandled = useRef(false); // Lock for Strict Mode
  const router = useRouter();
  const { user, setUser } = useAuth();

  useEffect(() => {
    if (user && mode !== 'reset') router.replace('/home');
  }, [user, mode, router]);

  useEffect(() => {
    if (linkHandled.current) return;
    linkHandled.current = true;
    window.history.replaceState(null, '', '/login'); // the secret does not stay in the address bar
    const token = link.get('verify');
    if (!token) return;
    api.post('/auth/verify', { token })
      .then(() => setNotice('Your email address is confirmed. You can log in now.'))
      .catch((err) => setError(errorMessage(err, 'Could not confirm your address. Please open the link again.')));
  }, [link]);

  const switchTo = (next: Mode) => {
    setMode(next);
    setPassword('');
    setError('');
    setNotice('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (mode === 'login') {
        setUser((await api.post('/auth/login', { email, password })).data);
      } else if (mode === 'signup') {
        await api.post('/auth/register', { email, password });
        switchTo('login');
        setNotice('Almost done: open the link we have sent to your email address, then log in.');
      } else if (mode === 'forgot') {
        await api.post('/auth/forgot', { email });
        switchTo('login');
        setNotice('If there is an account with this address, we have sent a link to reset the password.');
      } else {
        await api.post('/auth/reset', { token: link.get('reset'), password });
        setUser(null); // the server has ended every session
        switchTo('login');
        setNotice('Your new password is saved. You can log in now.');
      }
    } catch (err) {
      setError(errorMessage(err, 'No connection to the server. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  const choosesPassword = mode === 'signup' || mode === 'reset';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-color)]">
      <div className="w-full max-w-md bg-surface border border-border backdrop-blur-md rounded-2xl p-8 shadow-2xl">
        
        <div className="text-center mb-8">
          <h1 className="text-3xl font-extrabold bg-clip-text text-transparent bg-gradient-to-r from-violet-400 to-fuchsia-400 mb-2 flex items-center justify-center gap-3">
            <Monitor className="text-violet-400" /> 
            StreamTitle.AI
          </h1>
          <p className="text-slate-400">{{ login: 'Welcome back, Creator!', signup: 'Join the AI revolution.', forgot: 'Forgot your password?', reset: 'Choose a new password' }[mode]}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {mode !== 'reset' && (
            <div className="relative group">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-primary transition-colors" size={20} />
              <input
                type="email"
                aria-label="Email address"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                required
                className="w-full bg-[var(--bg-input)] border border-border rounded-xl py-3.5 pl-12 pr-4 text-slate-100 outline-none focus:border-primary focus:shadow-[0_0_15px_var(--primary-glow)] transition-all"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div className="relative group">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-primary transition-colors" size={20} />
              <input
                type="password"
                aria-label="Password"
                autoComplete={choosesPassword ? 'new-password' : 'current-password'}
                minLength={choosesPassword ? 8 : undefined}
                maxLength={200}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={choosesPassword ? 'New password (8+ characters)' : 'Password'}
                required
                className="w-full bg-[var(--bg-input)] border border-border rounded-xl py-3.5 pl-12 pr-4 text-slate-100 outline-none focus:border-primary focus:shadow-[0_0_15px_var(--primary-glow)] transition-all"
              />
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
              <AlertCircle size={16} className="flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div role="status" className="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/30 text-green-400 text-sm">
              <CheckCircle size={16} className="flex-shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <button 
            type="submit" 
            disabled={loading}
            className="w-full bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-bold py-3.5 rounded-xl shadow-[0_4px_20px_var(--primary-glow)] hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading ? 'Processing...' : (
              <>
                {BUTTON[mode]} <LogIn size={20} />
              </>
            )}
          </button>
        </form>

        <div className="my-6 flex items-center gap-4 before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
          <span className="text-slate-500 text-sm">OR</span>
        </div>

        <a
          href="/api/v1/auth/google"
          className="w-full bg-surface border border-border hover:bg-white/5 text-slate-200 font-medium py-3 rounded-xl transition-all flex items-center justify-center gap-2"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
          Sign in with Google
        </a>

        <div className="mt-6 flex flex-col items-center gap-3 text-slate-400 text-sm font-medium">
          <button onClick={() => switchTo(mode === 'login' ? 'signup' : 'login')} className="hover:text-primary transition-colors">
            {mode === 'login' ? "Don't have an account? Sign Up" : 'Back to Login'}
          </button>
          {mode === 'login' && (
            <button onClick={() => switchTo('forgot')} className="hover:text-primary transition-colors">Forgot password?</button>
          )}
        </div>

      </div>
    </div>
  );
}
