import { useRef } from 'react';
import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP, Flip);
gsap.defaults({ ease: 'power3.out', duration: 0.4 });

export { gsap, Flip, useGSAP };

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The children of the returned element move in one after the other when it appears.
export function useArrive<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useGSAP(() => {
    if (reducedMotion() || !ref.current?.children.length) return;
    // A long list is on screen as fast as a short one
    gsap.from(ref.current.children, { y: 14, opacity: 0, stagger: { amount: Math.min(0.05 * ref.current.children.length, 0.3) }, clearProps: 'transform,opacity' });
  });
  return ref;
}
