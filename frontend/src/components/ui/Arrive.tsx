'use client';

import type { ReactNode } from 'react';
import { useArrive } from '@/lib/motion';

export default function Arrive({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div ref={useArrive<HTMLDivElement>()} className={className}>{children}</div>;
}
