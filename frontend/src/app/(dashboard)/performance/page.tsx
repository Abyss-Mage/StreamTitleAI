'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Youtube, Twitch, Clock, Heart, Eye, Users, Video } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import type { TwitchAnalytics, YouTubeAnalytics } from '@/types';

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

  const renderStatCard = (label: string, value: string | number, icon: React.ReactNode, colorClass: string) => (
    <div className="bg-surface border border-border p-5 rounded-xl flex items-center gap-4 hover:border-primary/30 transition-colors">
      <div className={`p-3 rounded-lg bg-opacity-10 ${colorClass.replace('text-', 'bg-')}`}>
        {icon}
      </div>
      <div>
        <p className="text-slate-400 text-xs font-bold uppercase tracking-wider">{label}</p>
        <p className="text-2xl font-bold text-slate-100">{value ? value.toLocaleString() : 0}</p>
      </div>
    </div>
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col sm:flex-row gap-4 justify-between sm:items-end">
        <div>
          <h1 className="text-3xl font-bold text-slate-100">Performance Analytics</h1>
          <p className="text-slate-400">Deep dive into your channel metrics.</p>
        </div>
        <div className="flex bg-surface border border-border rounded-lg p-1">
          <button aria-pressed={activeTab === 'youtube'} onClick={() => setActiveTab('youtube')} className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-all ${activeTab === 'youtube' ? 'bg-red-600 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}>
            <Youtube size={16} /> YouTube
          </button>
          <button aria-pressed={activeTab === 'twitch'} onClick={() => setActiveTab('twitch')} className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-bold transition-all ${activeTab === 'twitch' ? 'bg-purple-600 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}>
            <Twitch size={16} /> Twitch
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-64 flex items-center justify-center text-slate-500">Loading data...</div>
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {activeTab === 'youtube' && (
            ytData ? (
              <div className="space-y-6 animate-in fade-in">
                <div className="flex items-center gap-4 bg-gradient-to-r from-red-900/20 to-surface border border-red-500/20 p-6 rounded-2xl">
                  <img src={ytData.thumbnail} className="w-16 h-16 rounded-full border-2 border-red-500" alt="Channel" />
                  <div>
                    <h2 className="text-xl font-bold text-slate-100">{ytData.channelTitle}</h2>
                    <span className="text-red-400 text-sm font-medium">YouTube Connected</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {renderStatCard("30d Views", ytData.stats.views, <Eye className="text-blue-400" size={24} />, "text-blue-400")}
                  {renderStatCard("Net Subs", ytData.stats.netSubs, <Users className="text-green-400" size={24} />, "text-green-400")}
                  {renderStatCard("Watch Hours", ytData.stats.watchTimeHours, <Clock className="text-orange-400" size={24} />, "text-orange-400")}
                  {renderStatCard("Likes", ytData.stats.likes, <Heart className="text-pink-400" size={24} />, "text-pink-400")}
                </div>
              </div>
            ) : <div className="text-center py-20 text-slate-500">{ytError} <Link href="/settings" className="text-primary font-bold underline">Open Settings</Link></div>
          )}

          {activeTab === 'twitch' && (
            twData ? (
              <div className="space-y-6 animate-in fade-in">
                <div className="flex items-center gap-4 bg-gradient-to-r from-purple-900/20 to-surface border border-purple-500/20 p-6 rounded-2xl">
                  <img src={twData.thumbnail} className="w-16 h-16 rounded-full border-2 border-purple-500" alt="Channel" />
                  <div>
                    <h2 className="text-xl font-bold text-slate-100">{twData.channelTitle}</h2>
                    <span className="text-purple-400 text-sm font-medium">Twitch Streamer</span>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {renderStatCard("Followers", twData.stats.followers, <Users className="text-purple-400" size={24} />, "text-purple-400")}
                  {renderStatCard("Status", twData.stats.isLive ? 'Live' : 'Offline', <Video className="text-blue-400" size={24} />, "text-blue-400")}
                  {renderStatCard("Current Viewers", twData.stats.currentViewers, <Eye className="text-red-400" size={24} />, "text-red-400")}
                </div>
              </div>
            ) : <div className="text-center py-20 text-slate-500">{twError} <Link href="/settings" className="text-primary font-bold underline">Open Settings</Link></div>
          )}
        </div>
      )}
    </div>
  );
}
