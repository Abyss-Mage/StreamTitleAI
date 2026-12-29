'use client';

import { useRef, useState } from 'react';
import { Flip, gsap, reducedMotion, useGSAP } from '@/lib/motion';
import type { GeneratorResult } from '@/types';
import Tabs from './Tabs';

const VIEWS = [{ id: 'home', label: 'Home page' }, { id: 'search', label: 'Search result' }, { id: 'phone', label: 'Phone' }] as const;
type View = (typeof VIEWS)[number]['id'];

// The words on the picture. Models often describe them: Bold yellow text saying "28 DAYS".
export function overlayText(thumbnail?: GeneratorResult['thumbnail']): string {
  const text = thumbnail?.layers?.find((layer) => /text/i.test(layer.type))?.content ?? '';
  return text.match(/["“]([^"”]+)["”]/)?.[1] ?? text;
}

interface VideoPreviewProps {
  title: string;
  overlay: string;
  views?: boolean;
}

// The title and the thumbnail plan together, roughly the way viewers meet them
export default function VideoPreview({ title, overlay, views = true }: VideoPreviewProps) {
  const [view, setView] = useState<View>('home');
  const before = useRef<Flip.FlipState>(null);
  const root = useRef<HTMLDivElement>(null);

  const show = (next: View) => {
    if (!reducedMotion()) before.current = Flip.getState(root.current!.querySelectorAll('[data-flip-id]'));
    setView(next);
  };
  useGSAP(() => {
    if (!before.current) return;
    Flip.from(before.current, { duration: 0.45, ease: 'power3.inOut', scale: true });
    before.current = null;
  }, [view]);
  useGSAP(() => {
    if (reducedMotion()) return;
    gsap.from('[data-layer]', { yPercent: 30, opacity: 0, duration: 0.6, stagger: 0.12, clearProps: 'transform,opacity' });
  }, { scope: root });

  const side = view === 'search';
  return (
    <div ref={root}>
      <div className={side ? 'grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)] items-start gap-4' : view === 'phone' ? 'max-w-[320px]' : ''}>
        <div data-flip-id="picture" aria-hidden="true" className="relative aspect-video overflow-hidden rounded-2xl bg-picture [container-type:inline-size]">
          <div className="absolute inset-x-0 bottom-0 h-2/5 bg-picture-low" />
          <div data-layer className="absolute bottom-0 right-[8%] flex h-[72%] w-[31%] items-center justify-center rounded-t-full bg-picture-subject px-[2%] text-center font-display text-[3.4cqw] font-medium leading-tight text-picture-ink">Main subject</div>
          <div data-layer className={`absolute left-[5%] top-[9%] line-clamp-3 w-[52%] font-display font-semibold leading-[0.98] tracking-tight text-field-ink [overflow-wrap:anywhere] ${overlay.length > 24 ? 'text-[8cqw]' : 'text-[14cqw]'}`}>{overlay}</div>
        </div>
        <p data-flip-id="title" className={`line-clamp-2 leading-snug [overflow-wrap:anywhere] ${side ? 'text-base sm:text-lg' : view === 'phone' ? 'mt-3 text-base' : 'mt-4 text-xl sm:text-[23px]'}`}>{title}</p>
      </div>
      {views && (
        <>
          <p className="mb-5 mt-2 text-sm text-muted">Roughly how viewers see it. The picture is a plan, not a finished thumbnail.</p>
          <Tabs label="Preview" items={VIEWS} value={view} onChange={show} />
        </>
      )}
    </div>
  );
}
