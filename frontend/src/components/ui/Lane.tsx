'use client';

import { useRef } from 'react';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';

// How much of a limit is used, drawn to scale. The numbers stand beside it as text.
export default function Lane({ used, limit }: { used: number; limit: number }) {
  const bar = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    gsap.to(bar.current, { scaleX: Math.min(used / limit, 1), duration: reducedMotion() ? 0 : 0.7 });
  }, [used, limit]);
  return (
    <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-accent-soft">
      <div ref={bar} className={`h-full origin-left scale-x-0 rounded-full ${used > limit ? 'bg-bad' : 'bg-accent'}`} />
    </div>
  );
}
