'use client';

import { useRef } from 'react';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';

interface TabsProps<T extends string> {
  label: string;
  items: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}

// A row of choices. The violet pill slides to the chosen one.
export default function Tabs<T extends string>({ label, items, value, onChange }: TabsProps<T>) {
  const row = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);

  useGSAP(() => {
    const place = (duration: number) => {
      const active = row.current!.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!active) return;
      gsap.set(pill.current, { width: active.offsetWidth, height: active.offsetHeight });
      gsap.to(pill.current, { x: active.offsetLeft, y: active.offsetTop, duration, ease: 'power3.inOut' });
    };
    place(placed.current && !reducedMotion() ? 0.28 : 0);
    placed.current = true;
    // The font has loaded or the window has changed
    const observer = new ResizeObserver(() => { if (!gsap.isTweening(pill.current)) place(0); });
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, [value]);

  return (
    <div ref={row} role="group" aria-label={label} className="relative flex w-fit max-w-full flex-wrap gap-1 rounded-[26px] bg-panel p-1">
      <span ref={pill} aria-hidden="true" className="absolute left-0 top-0 rounded-full bg-accent" />
      {items.map((item) => (
        <button
          key={item.id} type="button" aria-pressed={value === item.id} onClick={() => onChange(item.id)}
          className={`relative min-h-[44px] rounded-full px-4 font-display text-base font-medium lowercase transition-colors duration-200 ${value === item.id ? 'text-accent-ink' : 'text-ink-soft hover:text-ink'}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
