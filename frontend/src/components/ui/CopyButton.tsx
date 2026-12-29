'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'react-feather';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';

export default function CopyButton({ text, what }: { text: string; what: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const icon = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (state === 'idle') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  useGSAP(() => {
    if (state === 'copied' && !reducedMotion()) gsap.from(icon.current, { scale: 0.6, rotate: -20, duration: 0.35, ease: 'back.out(2)' });
  }, [state]);

  // Browsers refuse the clipboard on pages without HTTPS
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState('copied'); } catch { setState('failed'); }
  };

  return (
    <button type="button" onClick={copy} className={`btn min-w-[112px] ${state === 'copied' ? 'btn-done' : ''}`}>
      <span ref={icon} className="inline-flex">{state === 'copied' ? <Check size={16} /> : <Copy size={16} />}</span>
      <span aria-live="polite">{{ idle: 'Copy', copied: 'Copied', failed: 'No access' }[state]}<span className="sr-only"> {what}</span></span>
    </button>
  );
}
