'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'react-feather';
import { errorMessage } from '@/lib/api';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';
import Notice from './Notice';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

// The browser's own dialog: it keeps the keyboard inside, closes with Escape and gives the focus back.
// Render it only while it is open.
export default function Dialog({ title, onClose, children, wide = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // Layout effect: it closes while the dialog is still in the page, so the focus goes back
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useGSAP(() => {
    if (!reducedMotion()) gsap.from(ref.current, { y: 24, scale: 0.97, opacity: 0, duration: 0.3, clearProps: 'transform,opacity' });
  });
  return (
    <dialog
      ref={ref} aria-label={title} className={`sheet ${wide ? 'max-w-4xl' : 'max-w-md'}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} // the area around it
    >
      <div className="p-5 sm:p-7">
        <div className="mb-5 flex items-center justify-between gap-4">
          <h2 className="heading">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="btn btn-icon -my-1"><X size={18} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export interface Question {
  title: string;
  text: string;
  action: string;
  failed: string; // shown when the server gives no reason
  run: () => Promise<void>;
}

// Asks before something is deleted or ended
export function Confirm({ question, onClose }: { question: Question; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    try { await question.run(); onClose(); } catch (err) { setError(errorMessage(err, question.failed)); setBusy(false); }
  };
  return (
    <Dialog title={question.title} onClose={onClose}>
      <p className="mb-6 text-ink-soft [overflow-wrap:anywhere]">{question.text}</p>
      {error && <div className="mb-6"><Notice>{error}</Notice></div>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onClose} className="btn">Cancel</button>
        <button type="button" onClick={run} disabled={busy} className="btn btn-bad">{busy ? 'Please wait' : question.action}</button>
      </div>
    </Dialog>
  );
}
