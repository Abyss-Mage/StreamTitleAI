'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { api } from '@/lib/api';
import type { DailyIdea, Video, YouTubeAnalytics } from '@/types';
import OptimizeModal from '@/components/OptimizeModal';
import Arrive from '@/components/ui/Arrive';
import Lane from '@/components/ui/Lane';

export default function HomePage() {
  const { user } = useAuth();
  const router = useRouter();
  const [latestVideo, setLatestVideo] = useState<Video | null>(null);
  const [dailyIdea, setDailyIdea] = useState<DailyIdea | null>(null);
  const [stats, setStats] = useState<YouTubeAnalytics['stats'] | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [topic, setTopic] = useState('');
  const [showOptimize, setShowOptimize] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      try {
        // Parallel fetch: Video, Daily Idea, Analytics
        const [vidRes, ideaRes, statRes] = await Promise.allSettled([
          api.get('/youtube/videos'),
          api.get('/ai/daily-idea'),
          api.get('/youtube/analytics')
        ]);

        if (vidRes.status === 'fulfilled' && vidRes.value.data.videos?.length > 0) {
          setLatestVideo(vidRes.value.data.videos[0]);
        }
        if (ideaRes.status === 'fulfilled') setDailyIdea(ideaRes.value.data);
        if (statRes.status === 'fulfilled') setStats(statRes.value.data.stats);

      } finally { setLoaded(true); }
    };
    loadData();
  }, [user]);

  const start = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(`/generator?game=${encodeURIComponent(topic)}`);
  };

  return (
    <Arrive className="space-y-12 pb-10">
      <form onSubmit={start} className="space-y-6">
        <h1 className="title">What are you making next?</h1>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input type="text" aria-label="Game or topic" required maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="A game, like Hades II" className="field min-h-[56px] flex-1 px-6 text-lg sm:text-lg" />
          <button type="submit" className="btn btn-main min-h-[56px] px-8">Write the video</button>
          <button type="button" onClick={(e) => { if (e.currentTarget.form!.reportValidity()) router.push(`/discover?tab=keywords&topic=${encodeURIComponent(topic)}`); }} className="btn min-h-[56px]">Check the keyword</button>
        </div>
      </form>

      <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          <section>
            <h2 className="heading mb-4">Today&apos;s idea</h2>
            {!loaded ? <div className="skeleton h-44" /> : dailyIdea ? (
              <div className="panel">
                <h3 className="mb-2 text-2xl [overflow-wrap:anywhere]">{dailyIdea.title}</h3>
                <p className="mb-4 max-w-[60ch] text-ink-soft">{dailyIdea.idea}</p>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <p className="min-w-0 text-muted [overflow-wrap:anywhere]">{[dailyIdea.game, `${(dailyIdea.difficulty || 'medium').toLowerCase()} to make`].filter(Boolean).join(', ')}</p>
                  <Link href={`/generator?game=${encodeURIComponent(dailyIdea.game || '')}`} className="btn">Use this idea</Link>
                </div>
              </div>
            ) : <p className="panel text-ink-soft">Today&apos;s idea is not ready yet. Please look again later.</p>}
            <p className="mt-4 text-muted"><Link href="/discover" className="link">Find more ideas</Link> or <Link href="/pricing" className="link">see what Pro adds</Link></p>
          </section>

          {latestVideo && (
            <section>
              <h2 className="heading mb-4">Your latest video</h2>
              <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[220px_minmax(0,1fr)]">
                <img src={latestVideo.snippet.thumbnails.medium.url} alt="" className="aspect-video w-full rounded-2xl object-cover" />
                <div className="min-w-0">
                  <h3 className="own-words mb-4 line-clamp-2 text-xl [overflow-wrap:anywhere]">{latestVideo.snippet.title}</h3>
                  <button type="button" onClick={() => setShowOptimize(true)} className="btn">Optimize it</button>
                </div>
              </div>
            </section>
          )}
        </div>

        <section>
          <h2 className="heading mb-4">Road to monetization</h2>
          {!loaded ? <div className="skeleton h-44" /> : stats ? (
            <div className="space-y-6">
              <Goal name="Subscribers" have={stats.totalSubscribers} goal={1000} />
              <Goal name="Watch hours, last 12 months" have={stats.watchHours12Months} goal={4000} />
            </div>
          ) : (
            <div className="space-y-4 text-ink-soft">
              <p>YouTube asks for 1,000 subscribers and 4,000 watch hours in 12 months. Connect your channel to see how far you are.</p>
              <Link href="/settings" className="btn">Connect YouTube</Link>
            </div>
          )}
        </section>
      </div>

      {showOptimize && latestVideo && <OptimizeModal video={latestVideo} onClose={() => setShowOptimize(false)} />}
    </Arrive>
  );
}

function Goal({ name, have, goal }: { name: string; have: number; goal: number }) {
  return (
    <div>
      <p className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-display text-base font-medium lowercase">{name}</span>
        <span className="tabular-nums text-muted">{(have || 0).toLocaleString('en-US')} of {goal.toLocaleString('en-US')}</span>
      </p>
      <Lane used={Math.min(have || 0, goal)} limit={goal} />
    </div>
  );
}
