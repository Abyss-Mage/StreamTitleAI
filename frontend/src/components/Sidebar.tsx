'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Activity, ChevronLeft, ChevronRight, Clock, Compass, CreditCard, Edit3, Home, LogOut, MessageCircle, Moon, Send, Settings, Sliders, Sun, X, type Icon } from 'react-feather';
import { useAuth } from './AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';
import FeedbackModal from './FeedbackModal';
import Mark from './ui/Mark';

const WORK: [string, string, Icon][] = [
  ['/home', 'Home', Home],
  ['/performance', 'Performance', Activity],
  ['/generator', 'Generator', Edit3],
  ['/optimize', 'Optimize', Sliders],
  ['/discover', 'Discover', Compass],
  ['/coach', 'AI Coach', MessageCircle],
];
const ACCOUNT: [string, string, Icon][] = [
  ['/pricing', 'Pricing', CreditCard],
  ['/history', 'History', Clock],
  ['/settings', 'Settings', Settings],
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { setUser } = useAuth();
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'dark'); // only rendered in the browser, after sign-in
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [error, setError] = useState('');
  const aside = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    aside.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // The mark behind the current page slides to the next one
  useGSAP(() => {
    const place = (duration: number) => {
      const active = aside.current!.querySelector<HTMLElement>('[aria-current="page"]');
      gsap.set(pill.current, { autoAlpha: active ? 1 : 0 });
      if (active) gsap.to(pill.current, { y: active.offsetTop, duration, ease: 'power3.inOut' });
    };
    place(placed.current && !reducedMotion() ? 0.3 : 0);
    placed.current = true;
    const observer = new ResizeObserver(() => { if (!gsap.isTweening(pill.current)) place(0); });
    observer.observe(aside.current!);
    return () => observer.disconnect();
  }, [pathname, isCollapsed]);

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    localStorage.setItem('theme', next);
    document.documentElement.dataset.theme = next;
  };

  const handleSignOut = async () => {
    setError('');
    try {
      await api.post('/auth/logout');
    } catch (err) {
      setError(errorMessage(err, 'You are still signed in: the server did not answer.'));
      return;
    }
    setUser(null);
    router.push('/login');
  };

  const row = `flex min-h-[44px] w-full items-center gap-3 rounded-full px-3.5 font-display text-base font-medium lowercase transition-colors duration-150 hover:text-ink ${isCollapsed ? 'md:justify-center md:px-0' : ''}`;
  const text = isCollapsed ? 'md:sr-only' : '';

  const renderLink = ([href, label, Icon]: [string, string, Icon]) => {
    const active = pathname?.startsWith(href);
    return (
      <Link key={href} href={href} title={isCollapsed ? label : undefined} aria-current={active ? 'page' : undefined} className={`${row} ${active ? 'text-ink' : 'text-muted'}`}>
        <Icon size={17} className="shrink-0" /><span className={text}>{label}</span>
      </Link>
    );
  };

  return (
    <>
      <div aria-hidden="true" onClick={onClose} className={`fixed inset-0 z-40 bg-[var(--scrim)] transition-opacity duration-300 md:hidden ${isOpen ? '' : 'pointer-events-none opacity-0'}`} />

      <aside
        ref={aside}
        className={`fixed inset-y-0 left-0 z-50 w-64 shrink-0 overflow-y-auto bg-panel transition-[transform,visibility] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] md:visible md:relative md:h-dvh md:translate-x-0 md:bg-transparent
          ${isOpen ? 'translate-x-0' : 'invisible -translate-x-full'} ${isCollapsed ? 'md:w-[76px]' : 'md:w-[216px]'}`}
      >
        <div className="relative isolate flex min-h-full flex-col p-3.5 pt-6">
          <span ref={pill} aria-hidden="true" className="absolute inset-x-3.5 top-0 -z-10 h-11 rounded-full bg-raised" />

          <div className={`mb-7 flex min-h-[44px] items-center justify-between px-2 ${isCollapsed ? 'md:justify-center' : ''}`}>
            <Link href="/home" onClick={onClose} aria-label="StreamTitle.AI, home" className="flex items-center gap-2.5 font-display text-xl font-medium lowercase tracking-tight">
              <Mark size={26} /><span className={isCollapsed ? 'md:hidden' : ''}>StreamTitle.AI</span>
            </Link>
            <button type="button" onClick={onClose} aria-label="Close menu" className="btn btn-icon md:hidden"><X size={18} /></button>
          </div>

          <nav onClick={onClose} aria-label="Main" className="flex flex-col gap-1">{WORK.map(renderLink)}</nav>

          <div className="mt-auto flex flex-col gap-1 pt-8">
            <nav onClick={onClose} aria-label="Account" className="flex flex-col gap-1">{ACCOUNT.map(renderLink)}</nav>
            <button type="button" onClick={() => { onClose(); setIsFeedbackOpen(true); }} title={isCollapsed ? 'Feedback' : undefined} className={`${row} text-muted`}>
              <Send size={17} className="shrink-0" /><span className={text}>Feedback</span>
            </button>
            {error && <p role="alert" className="px-3.5 py-2 text-sm text-bad">{error}</p>}
            <div className={`mt-3 flex gap-2 px-1 ${isCollapsed ? 'md:flex-col md:items-center' : ''}`}>
              <button type="button" onClick={toggleTheme} title={theme === 'light' ? 'Dark theme' : 'Light theme'} aria-label={theme === 'light' ? 'Use the dark theme' : 'Use the light theme'} className="btn btn-icon">
                {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
              </button>
              <button type="button" onClick={handleSignOut} title="Sign out" aria-label="Sign out" className="btn btn-icon"><LogOut size={17} /></button>
              <button type="button" onClick={() => setIsCollapsed(!isCollapsed)} title={isCollapsed ? 'Wider menu' : 'Narrow menu'} aria-label={isCollapsed ? 'Expand menu' : 'Collapse menu'} className="btn btn-icon hidden md:inline-flex">
                {isCollapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
              </button>
            </div>
          </div>
        </div>
      </aside>

      {isFeedbackOpen && <FeedbackModal onClose={() => setIsFeedbackOpen(false)} />}
    </>
  );
}
