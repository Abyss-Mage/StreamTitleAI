'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import type { TwitchAnalytics, YouTubeAnalytics } from '@/types';
import SubscribersTab from '@/components/discover/SubscribersTab';
import Arrive from '@/components/ui/Arrive';
import Empty from '@/components/ui/Empty';
import Tabs from '@/components/ui/Tabs';

const PLATFORMS = [{ id: 'youtube', label: 'YouTube' }, { id: 'twitch', label: 'Twitch' }] as const;

export default function PerformancePage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'youtube' | 'twitch'>('youtube');
  const [ytData, setYtData] = useState<YouTubeAnalytics | null>(null);
  const [twData, setTwData] = useState<TwitchAnalytics | null>(null);
  const [ytError, setYtError] = useState('');
  const [twError, setTwError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      try {
        const results = await Promise.allSettled([
          api.get('/youtube/analytics'),
          api.get('/twitch/analytics')
        ]);

        const [ytResult, twResult] = results;

        if (ytResult.status === 'fulfilled') setYtData(ytResult.value.data);
        else setYtError(errorMessage(ytResult.reason, 'Failed to load your YouTube stats. Please try again.'));
        if (twResult.status === 'fulfilled') setTwData(twResult.value.data);
        else setTwError(errorMessage(twResult.reason, 'Failed to load your Twitch stats. Please try again.'));

      } catch (err) {
        console.error("Error loading performance data", err);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [user]);

  return (
    <div className="space-y-9 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="title">Performance</h1>
        <Tabs label="Platform" items={PLATFORMS} value={activeTab} onChange={setActiveTab} />
      </div>

      {loading ? (
        <div role="status" aria-label="Loading your numbers" className="space-y-6"><div className="skeleton h-16 max-w-sm" /><div className="skeleton h-32" /></div>
      ) : activeTab === 'youtube' ? (
        ytData ? (
          <Arrive key="youtube" className="space-y-9">
            <Channel name={ytData.channelTitle} picture={ytData.thumbnail} note={`${(ytData.stats.totalSubscribers || 0).toLocaleString('en-US')} subscribers on YouTube`} />
            <Numbers title="Last 30 days" items={[
              ['Views', ytData.stats.views],
              ['New subscribers, net', ytData.stats.netSubs],
              ['Watch hours', ytData.stats.watchTimeHours],
              ['Likes', ytData.stats.likes],
            ]} />
            <SubscribersTab />
          </Arrive>
        ) : <NotConnected name="YouTube" reason={ytError} />
      ) : twData ? (
        <Arrive key="twitch" className="space-y-9">
          <Channel name={twData.channelTitle} picture={twData.thumbnail} note={twData.stats.isLive ? 'Live on Twitch now' : 'Not live on Twitch right now'} />
          <Numbers title="Right now" items={[['Followers', twData.stats.followers], ['Viewers', twData.stats.currentViewers]]} />
        </Arrive>
      ) : <NotConnected name="Twitch" reason={twError} />}
    </div>
  );
}

function Channel({ name, picture, note }: { name: string; picture?: string; note: string }) {
  return (
    <div className="flex items-center gap-4">
      {picture && <img src={picture} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />}
      <div className="min-w-0">
        <h2 className="text-2xl [overflow-wrap:anywhere]">{name}</h2>
        <p className="text-muted">{note}</p>
      </div>
    </div>
  );
}

function Numbers({ title, items }: { title: string; items: [string, number][] }) {
  return (
    <section>
      <h2 className="heading mb-4">{title}</h2>
      <dl className={`grid grid-cols-2 gap-x-6 gap-y-7 ${items.length > 2 ? 'lg:grid-cols-4' : 'max-w-xl'}`}>
        {items.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col-reverse justify-end border-t border-line pt-3">
            <dd className="font-display text-[28px] font-light sm:text-[40px] leading-tight tabular-nums [overflow-wrap:anywhere]">{(value || 0).toLocaleString('en-US')}</dd>
            <dt className="font-display font-medium lowercase text-muted">{label}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
}

function NotConnected({ name, reason }: { name: string; reason: string }) {
  return (
    <Empty title={`No ${name} numbers yet`}>
      <p>{reason}</p>
      <Link href="/settings" className="btn">Open settings</Link>
    </Empty>
  );
}
