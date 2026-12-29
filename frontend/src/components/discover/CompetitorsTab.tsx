'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage, errorCode } from '@/lib/api';
import Arrive from '@/components/ui/Arrive';
import Notice from '@/components/ui/Notice';
import { Ideas } from './KeywordsTab';
import TopicForm from './TopicForm';

interface CompetitorResult {
  competitorAnalysis: { assumedStrategy: string; whatWorks: string };
  contentGaps: { gap: string; opportunity: string }[];
  videoIdeas: { title: string; strategy: string }[];
}

export default function CompetitorsTab() {
  const { user } = useAuth();
  const [topic, setTopic] = useState('');
  const [profiles, setProfiles] = useState<{ id: string; name: string }[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [results, setResults] = useState<CompetitorResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPro, setNeedsPro] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const loadProfiles = async () => {
      if(!user) return;
      try {
        const res = await api.get('/profile');
        setProfiles(res.data);
        if(res.data.length > 0) setSelectedProfileId(res.data[0].id);
      } catch(e) { console.error(e); }
    };
    loadProfiles();
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.post('/ai/discover/competitor', 
        { topic, profileId: selectedProfileId });
      setResults(res.data);
    } catch(e) {
      setError(errorMessage(e, 'Failed to analyze this competitor. Please try again.'));
      setNeedsPro(errorCode(e) === 'upgrade');
    } finally { setIsLoading(false); }
  };

  return (
    <div className="space-y-8">
      <TopicForm label="Competitor channel or topic" intro="The AI's view of what a channel does well and what it leaves out. It has no access to their real numbers." placeholder="A channel name" action="Analyze" busy="Analyzing" topic={topic} setTopic={setTopic} isLoading={isLoading} onSubmit={handleSubmit}>
        <div className="sm:w-52">
          <label htmlFor="competitor-profile" className="label">Creator profile</label>
          <select id="competitor-profile" value={selectedProfileId} onChange={e => setSelectedProfileId(e.target.value)} className="field">
            {profiles.length === 0 && <option value="">None yet</option>}
            {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </TopicForm>
      {error && <Notice>{error} {needsPro && <Link href="/pricing" className="link">See plans</Link>}</Notice>}
      {isLoading ? <div role="status" aria-label="Analyzing" className="grid gap-6 md:grid-cols-2"><div className="skeleton h-64" /><div className="skeleton h-64" /></div> : results && (
        <Arrive className="grid gap-10 border-t border-line pt-8 md:grid-cols-2">
          <div className="min-w-0 space-y-8">
            <section>
              <h2 className="heading mb-3">What they do</h2>
              <p className="text-ink-soft">{results.competitorAnalysis.assumedStrategy}</p>
              <h3 className="label mb-1 mt-5">What works</h3>
              <p className="text-ink-soft">{results.competitorAnalysis.whatWorks}</p>
            </section>
            <Ideas title="What they leave out" ideas={results.contentGaps.map((gap) => ({ title: gap.gap, note: gap.opportunity }))} />
          </div>
          <Ideas title="Videos to make" ideas={results.videoIdeas.map((idea) => ({ title: idea.title, note: idea.strategy }))} />
        </Arrive>
      )}
    </div>
  );
}
