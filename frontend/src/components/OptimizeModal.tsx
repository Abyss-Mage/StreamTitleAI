'use client';

import { useState } from 'react';
import type { Video } from '@/types';
import { api, errorMessage } from '@/lib/api';
import Arrive from './ui/Arrive';
import CopyButton from './ui/CopyButton';
import Dialog from './ui/Dialog';
import Lane from './ui/Lane';
import Notice from './ui/Notice';

interface OptimizeResult {
  originalScore: number;
  newScore: number;
  overallSuggestion: string;
  newTitle: string;
  newDescription: string;
  newTags: string[];
}

interface OptimizeModalProps {
  video: Video;
  onClose: () => void;
}

// Some models write line breaks as the two characters \n
const formatText = (text: string) => text?.replace(/\\n/g, '\n') || '';

export default function OptimizeModal({ video, onClose }: OptimizeModalProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<OptimizeResult | null>(null);

  const handleOptimize = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await api.post('/ai/optimize', { videoDetails: video });
      setResults(response.data);
    } catch (err) {
      setError(errorMessage(err, 'There are no suggestions this time. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog title="Optimize this video" onClose={onClose} wide>
      <div className="mb-6 flex items-center gap-4">
        <img src={video.snippet.thumbnails.medium.url} alt="" className="aspect-video w-28 shrink-0 rounded-xl object-cover sm:w-40" />
        <p className="line-clamp-3 min-w-0 text-lg leading-snug [overflow-wrap:anywhere]">{video.snippet.title}</p>
      </div>

      {error && <div className="mb-6"><Notice>{error}</Notice></div>}

      {!results && (
        <div className="space-y-5">
          <p role={isLoading ? 'status' : undefined} className="max-w-[60ch] text-ink-soft">
            {isLoading ? 'Reading your title, description and tags. This can take up to a minute.' : 'You get a new title, description and tags in the voice of your creator profile, next to the ones you have now. Nothing changes on YouTube.'}
          </p>
          {isLoading ? <div className="skeleton h-40" /> : <button type="button" onClick={handleOptimize} className="btn btn-main">Suggest improvements</button>}
        </div>
      )}

      {results && (
        <Arrive className="divide-y divide-line">
          <div className="space-y-3 pb-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="heading">Why change it</h3>
              <p className="tabular-nums text-muted">The AI rates it {results.newScore} of 100, before {results.originalScore}</p>
            </div>
            <Lane used={results.newScore} limit={100} />
            <p className="max-w-[68ch] text-ink-soft">{results.overallSuggestion}</p>
          </div>
          <Change label="Title" before={video.snippet.title} after={results.newTitle} large />
          <Change label="Description" before={formatText(video.snippet.description)} after={formatText(results.newDescription)} />
          <Change label="Tags" before={(video.snippet.tags ?? []).join(', ')} after={results.newTags.join(', ')} />
        </Arrive>
      )}
    </Dialog>
  );
}

function Change({ label, before, after, large = false }: { label: string; before: string; after: string; large?: boolean }) {
  return (
    <section className="py-6 last:pb-0">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h3 className="heading">{label}</h3>
        <CopyButton text={after} what={label.toLowerCase()} />
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="min-w-0">
          <p className="label">Now</p>
          <p tabIndex={0} className="max-h-52 overflow-y-auto whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">{before || 'Empty'}</p>
        </div>
        <div className="min-w-0">
          <p className="label">Suggested</p>
          <p tabIndex={0} className={`max-h-52 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] ${large ? 'text-xl leading-snug' : ''}`}>{after}</p>
        </div>
      </div>
    </section>
  );
}
