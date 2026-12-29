import type { ReactNode } from 'react';

// Says what belongs here and offers the step that fills it
export default function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="panel sm:p-8">
      <h2 className="heading mb-3">{title}</h2>
      <div className="flex max-w-[60ch] flex-col items-start gap-5 text-ink-soft">{children}</div>
    </div>
  );
}
