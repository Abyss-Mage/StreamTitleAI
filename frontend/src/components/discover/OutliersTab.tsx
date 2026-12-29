'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import Arrive from '@/components/ui/Arrive';
import CopyButton from '@/components/ui/CopyButton';
import Notice from '@/components/ui/Notice';
import TopicForm from './TopicForm';

interface Idea {
  title: string;
  concept: string;
  hook: string;
}

export default function OutliersTab() {
  const [topic, setTopic] = useState('');
  const [results, setResults] = useState<{ ideas: Idea[] } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    try {
      const response = await api.post('/ai/discover/outliers', 
        { topic });
      setResults(response.data);
    } catch (err) {
      setError(errorMessage(err, 'Failed to generate ideas. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      <TopicForm label="Game or topic" intro="Less obvious video ideas for a game or a topic, with an opening line for each." placeholder="Minecraft" action="Find ideas" busy="Looking" topic={topic} setTopic={setTopic} isLoading={isLoading} onSubmit={handleSubmit} />
      {error && <Notice>{error}</Notice>}
      {isLoading ? <div role="status" aria-label="Looking for ideas" className="space-y-4"><div className="skeleton h-36" /><div className="skeleton h-36" /></div> : results && (
        <Arrive className="divide-y divide-line border-t border-line">
          {results.ideas.map((idea, index) => (
            <section key={index} className="py-6">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-4 sm:flex-nowrap">
                <h2 className="text-[22px]">{idea.title}</h2>
                <CopyButton text={idea.title} what="title" />
              </div>
              <div className="grid gap-5 md:grid-cols-2 md:gap-10">
                <div><h3 className="label">The idea</h3><p className="text-ink-soft">{idea.concept}</p></div>
                <div><h3 className="label">The first 10 seconds</h3><p className="text-ink-soft">{idea.hook}</p></div>
              </div>
            </section>
          ))}
        </Arrive>
      )}
    </div>
  );
}
