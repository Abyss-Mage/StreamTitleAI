'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import Arrive from '@/components/ui/Arrive';
import CopyButton from '@/components/ui/CopyButton';
import Notice from '@/components/ui/Notice';
import TopicForm from './TopicForm';

interface KeywordResult {
  primaryKeyword: string;
  searchIntent: string;
  relatedKeywords: string[];
  videoIdeas: { title: string; keywordFocus: string }[];
}

export default function KeywordsTab({ initialTopic = '' }: { initialTopic?: string }) {
  const [topic, setTopic] = useState(initialTopic);
  const [results, setResults] = useState<KeywordResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await api.post('/ai/discover/keywords', 
        { topic });
      setResults(response.data);
    } catch (err) {
      setError(errorMessage(err, 'Failed to analyze keywords. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <TopicForm label="Topic" intro="What people want when they search for a topic, and the related words worth using." placeholder="Hades II builds" action="Check it" busy="Checking" topic={topic} setTopic={setTopic} isLoading={isLoading} onSubmit={handleSubmit} />
      {error && <Notice>{error}</Notice>}
      {isLoading ? <div role="status" aria-label="Checking the keyword" className="grid gap-6 md:grid-cols-2"><div className="skeleton h-64" /><div className="skeleton h-64" /></div> : results && (
        <Arrive className="grid gap-10 border-t border-line pt-8 md:grid-cols-2">
          <div className="min-w-0 space-y-8">
            <section>
              <h2 className="label">Main keyword</h2>
              <p className="mb-3 font-display text-[28px] font-medium leading-tight tracking-tight [overflow-wrap:anywhere]">{results.primaryKeyword}</p>
              <p className="text-ink-soft">{results.searchIntent}</p>
            </section>
            <section>
              <div className="mb-3 flex items-center justify-between gap-4">
                <h2 className="heading">Related keywords</h2>
                <CopyButton text={results.relatedKeywords.join(', ')} what="related keywords" />
              </div>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-ink-soft">{results.relatedKeywords.map((word, i) => <li key={i} className="[overflow-wrap:anywhere]">{word}</li>)}</ul>
            </section>
          </div>
          <Ideas title="Videos to make" ideas={results.videoIdeas.map((idea) => ({ title: idea.title, note: `For the keyword ${idea.keywordFocus}` }))} />
        </Arrive>
      )}
    </div>
  );
}

export function Ideas({ title, ideas }: { title: string; ideas: { title: string; note: string }[] }) {
  return (
    <section className="min-w-0">
      <h2 className="heading mb-2">{title}</h2>
      <ul className="divide-y divide-line">
        {ideas.map((idea, i) => (
          <li key={i} className="py-4 [overflow-wrap:anywhere]"><p className="text-lg leading-snug">{idea.title}</p><p className="mt-1 text-muted">{idea.note}</p></li>
        ))}
      </ul>
    </section>
  );
}
