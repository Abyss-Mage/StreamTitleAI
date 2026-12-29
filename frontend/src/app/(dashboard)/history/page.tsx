'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type { HistoryItem } from '@/types';
import Link from 'next/link';
import Arrive from '@/components/ui/Arrive';
import { Confirm } from '@/components/ui/Dialog';
import Empty from '@/components/ui/Empty';
import Notice from '@/components/ui/Notice';

export default function HistoryPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [asksToClear, setAsksToClear] = useState(false);

  useEffect(() => {
    const fetchHistory = async () => {
      try {
        setHistory((await api.get<HistoryItem[]>('/history')).data);
      } catch (err) {
        console.error(err);
        setError('Could not load your history. Please try again later.');
      } finally {
        setLoading(false);
      }
    };
    fetchHistory();
  }, []);

  // The generator page picks this up and shows the saved result
  const openItem = (item: HistoryItem) => {
    sessionStorage.setItem('loadItem', JSON.stringify(item));
    router.push('/generator');
  };

  const clearAll = async () => {
    await api.delete('/history');
    setHistory([]);
  };

  return (
    <div className="space-y-9 pb-10">
      <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-4">
        <h1 className="title">History</h1>
        {history.length > 0 && <button type="button" onClick={() => setAsksToClear(true)} className="btn btn-bad">Clear all</button>}
      </div>

      {error && <Notice>{error}</Notice>}

      {loading ? (
        <div role="status" aria-label="Loading your history" className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="skeleton h-20" />)}</div>
      ) : history.length === 0 ? !error && (
        <Empty title="Nothing here yet">
          <p>Everything you generate is saved here, so you can open and copy it again.</p>
          <Link href="/generator" className="btn">Write your first video</Link>
        </Empty>
      ) : (
        <Arrive className="divide-y divide-line border-y border-line">
          {history.map(item => (
            <button key={item.id} type="button" onClick={() => openItem(item)} className="group grid w-full gap-x-6 gap-y-1 py-4 text-left sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_90px_100px] sm:items-baseline">
              <span className="truncate font-display text-lg font-medium underline-offset-4 group-hover:underline">{item.game || 'Unknown game'}</span>
              <span className="line-clamp-2 text-ink-soft [overflow-wrap:anywhere]">{item.platformTitle}</span>
              <span className="flex gap-4 text-muted sm:contents"><span>{item.preferences?.platform || 'YouTube'}</span>
              <span className="tabular-nums sm:text-right">{new Date(item.createdAt).toLocaleDateString()}</span></span>
            </button>
          ))}
        </Arrive>
      )}

      {asksToClear && (
        <Confirm onClose={() => setAsksToClear(false)} question={{
          title: 'Clear your history?', action: 'Clear all', run: clearAll,
          text: `${history.length === 1 ? 'Your saved result is' : `All ${history.length} saved results are`} deleted. This cannot be undone.`,
          failed: 'Your history was not cleared. Please try again.',
        }} />
      )}
    </div>
  );
}
