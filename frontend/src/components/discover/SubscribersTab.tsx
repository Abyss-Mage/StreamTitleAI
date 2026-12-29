'use client';

import { useState, useEffect } from 'react';
import { AreaChart, Area, ReferenceLine, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from 'recharts';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { reducedMotion } from '@/lib/motion';
import Empty from '@/components/ui/Empty';

export default function SubscribersTab() {
  const { user } = useAuth();
  const [data, setData] = useState<{ day: string; Gained: number; Lost: number; Net: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      if(!user) return;
      try {
        const res = await api.get('/youtube/analytics/growth');
        setData(res.data.growthData || []);
      } catch(e) { setError(errorMessage(e, 'Failed to load growth data. Please try again.')); } finally { setLoading(false); }
    };
    fetchData();
  }, [user]);

  if (loading) return <div role="status" aria-label="Loading your subscribers" className="skeleton h-80" />;
  if (error) return <Empty title="No subscriber numbers yet"><p role="alert">{error}</p><Link href="/settings" className="btn">Open settings</Link></Empty>;
  if (data.length === 0) return <Empty title="No subscriber numbers yet"><p>YouTube has no daily numbers for the last 30 days.</p></Empty>;

  const total = data.reduce((sum, day) => sum + day.Net, 0);
  const signed = (n: number) => (n > 0 ? `+${n.toLocaleString('en-US')}` : n.toLocaleString('en-US'));
  const tick = { fill: 'var(--muted)', fontSize: 13 };

  return (
    <section>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6">
        <h2 className="heading">Subscribers gained or lost each day</h2>
        <p className="tabular-nums text-muted">{signed(total)} in the last 30 days</p>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--line)" />
          <ReferenceLine y={0} stroke="var(--line-strong)" />
          <XAxis dataKey="day" tick={tick} tickLine={false} axisLine={false} minTickGap={40} />
          <YAxis tick={tick} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip
            formatter={(value) => [signed(Number(value)), 'subscribers']}
            contentStyle={{ background: 'var(--raised)', border: 0, borderRadius: 12, color: 'var(--ink)' }}
            itemStyle={{ color: 'var(--ink)' }} cursor={{ stroke: 'var(--line-strong)' }}
          />
          <Area type="linear" dataKey="Net" stroke="var(--focus)" strokeWidth={2} fill="var(--accent)" fillOpacity={0.16} isAnimationActive={!reducedMotion()} animationDuration={700} />
        </AreaChart>
      </ResponsiveContainer>
    </section>
  );
}
