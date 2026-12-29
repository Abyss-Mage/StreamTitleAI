'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import Mark from '@/components/ui/Mark';
import Notice from '@/components/ui/Notice';
import VideoPreview from '@/components/ui/VideoPreview';
import Arrive from '@/components/ui/Arrive';

type Mode = 'login' | 'signup' | 'forgot' | 'reset';

const BUTTON: Record<Mode, string> = { login: 'Log in', signup: 'Create account', forgot: 'Send reset link', reset: 'Save new password' };
const TITLE: Record<Mode, string> = { login: 'Log in', signup: 'Create an account', forgot: 'Reset your password', reset: 'Choose a new password' };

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
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="flex flex-col px-5 py-7 sm:px-10">
        <p className="flex items-center gap-2.5 font-display text-xl font-medium lowercase tracking-tight"><Mark size={26} />StreamTitle.AI</p>

        <Arrive key={mode} className="mx-auto my-auto w-full max-w-sm space-y-6 py-10">
          <h1 className="title">{TITLE[mode]}</h1>

          <form onSubmit={handleSubmit} className="space-y-5">
            {mode !== 'reset' && (
              <div>
                <label htmlFor="email" className="label">Email address</label>
                <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="field" />
              </div>
            )}
            {mode !== 'forgot' && (
              <div>
                <label htmlFor="password" className="label">Password</label>
                <input
                  id="password" type="password" required maxLength={200}
                  autoComplete={choosesPassword ? 'new-password' : 'current-password'}
                  minLength={choosesPassword ? 8 : undefined}
                  aria-describedby={choosesPassword ? 'password-rule' : undefined}
                  value={password} onChange={(e) => setPassword(e.target.value)} className="field"
                />
                {choosesPassword && <p id="password-rule" className="mt-1.5 text-sm text-muted">At least 8 characters.</p>}
              </div>
            )}

            {error && <Notice>{error}</Notice>}
            {notice && <Notice ok>{notice}</Notice>}

            <button type="submit" disabled={loading} className="btn btn-main w-full">{loading ? 'Please wait' : BUTTON[mode]}</button>
          </form>

          {(mode === 'login' || mode === 'signup') && (
            <a href="/api/v1/auth/google" className="btn w-full">
              <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden="true"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
              <span>Continue with <span className="own-words">Google</span></span>
            </a>
          )}

          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <button type="button" onClick={() => switchTo(mode === 'login' ? 'signup' : 'login')} className="link min-h-[44px]">{mode === 'login' ? 'Create an account' : 'Back to log in'}</button>
            {mode === 'login' && <button type="button" onClick={() => switchTo('forgot')} className="link min-h-[44px]">Forgot your password?</button>}
          </div>
        </Arrive>
      </main>

      <aside aria-label="Example" className="m-4 ml-0 hidden flex-col justify-center rounded-2xl bg-panel p-12 lg:flex">
        <div className="mx-auto w-full max-w-[520px]">
          <p className="mb-8 max-w-[22ch] font-display text-[34px] font-medium leading-tight tracking-tight">See your video the way viewers will, before you publish it.</p>
          <VideoPreview title="I Have 28 Days to Get Rich in Stardew Valley" overlay="28 DAYS" views={false} />
          <p className="mt-2 text-sm text-muted">An example.</p>
        </div>
      </aside>
    </div>
  );
}
