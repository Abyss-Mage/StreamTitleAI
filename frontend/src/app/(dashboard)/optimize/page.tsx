'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import OptimizeModal from '@/components/OptimizeModal';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import type { Video } from '@/types';
import Arrive from '@/components/ui/Arrive';
import Empty from '@/components/ui/Empty';

export default function OptimizePage() {
  const { user } = useAuth();
  const [videos, setVideos] = useState<Video[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<Video | null>(null);

  useEffect(() => {
    const fetchVideos = async () => {
      if (!user) return;
      setIsLoading(true);
      try {
        const response = await api.get('/youtube/videos');
        setVideos(response.data.videos || []);
      } catch (err) {
        console.error("Error fetching videos:", err);
        setError(errorMessage(err, 'Failed to load videos. Please try again.'));
      } finally {
        setIsLoading(false);
      }
    };
    fetchVideos();
  }, [user]);

  // Formatter
  const fmt = (num: string) => new Intl.NumberFormat('en-US', { notation: "compact" }).format(Number(num) || 0);

  return (
    <div className="space-y-9 pb-10">
      <div className="space-y-3">
        <h1 className="title">Optimize</h1>
        <p className="max-w-[60ch] text-ink-soft">Choose a video to get a better title, description and tags.</p>
      </div>

      {isLoading ? (
        <div role="status" aria-label="Loading your videos" className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map(i => <div key={i} className="skeleton aspect-video" />)}
        </div>
      ) : error ? (
        <Empty title="No videos to show">
          <p role="alert">{error}</p>
          <Link href="/settings" className="btn">Open settings</Link>
        </Empty>
      ) : videos.length === 0 ? (
        <Empty title="No videos yet">
          <p>Videos you upload to your YouTube channel appear here.</p>
          <Link href="/generator" className="btn">Write your first one</Link>
        </Empty>
      ) : (
        <Arrive className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((video) => (
            <article key={video.id} className="flex min-w-0 flex-col">
              <img src={video.snippet.thumbnails.maxres?.url || video.snippet.thumbnails.medium.url} alt="" loading="lazy" className="aspect-video w-full rounded-2xl object-cover" />
              <h2 className="mb-1 mt-3 line-clamp-2 text-lg leading-snug [overflow-wrap:anywhere]" title={video.snippet.title}>{video.snippet.title}</h2>
              <p className="mb-4 tabular-nums text-muted">{fmt(video.statistics.viewCount)} views, {fmt(video.statistics.likeCount)} likes</p>
              <button type="button" onClick={() => setSelectedVideo(video)} className="btn mt-auto self-start">Optimize<span className="sr-only"> {video.snippet.title}</span></button>
            </article>
          ))}
        </Arrive>
      )}

      {selectedVideo && <OptimizeModal video={selectedVideo} onClose={() => setSelectedVideo(null)} />}
    </div>
  );
}
