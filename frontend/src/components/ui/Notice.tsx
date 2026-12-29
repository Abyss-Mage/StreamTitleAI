import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle } from 'react-feather';

export default function Notice({ ok = false, children }: { ok?: boolean; children: ReactNode }) {
  const Icon = ok ? CheckCircle : AlertCircle;
  return (
    <div role={ok ? 'status' : 'alert'} className={`flex items-start gap-3 rounded-2xl bg-panel px-4 py-3 ${ok ? 'text-ink' : 'text-bad'}`}>
      <Icon size={18} className="mt-[3px] shrink-0" />
      <div className="min-w-0 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}
