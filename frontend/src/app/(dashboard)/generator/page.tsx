'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { useModels } from '@/lib/useModels';
import type { GeneratorResult } from '@/types';
import Arrive from '@/components/ui/Arrive';
import CopyButton from '@/components/ui/CopyButton';
import Lane from '@/components/ui/Lane';
import Notice from '@/components/ui/Notice';
import VideoPreview, { overlayText } from '@/components/ui/VideoPreview';

interface UserProfile {
  id: string;
  name: string;
}

// What each platform allows, in characters. Kick is missing: we have no confirmed numbers.
const LIMITS: Record<string, { title?: number; description?: number; tags?: number }> = {
  YouTube: { title: 100, description: 5000, tags: 500 },
  Twitch: { title: 140 },
};

// Set by the History page when a saved result is opened
function readSavedItem(): GeneratorResult | null {
  try {
    return JSON.parse(sessionStorage.getItem('loadItem') || 'null');
  } catch {
    return null;
  }
}

export default function GeneratorPage() {
  const searchParams = useSearchParams(); // the daily idea links here with ?game=
  const [result, setResult] = useState(readSavedItem);
  const [gameName, setGameName] = useState(result?.preferences?.originalQuery || result?.game || searchParams.get('game') || '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [platform, setPlatform] = useState('YouTube');
  const [descriptionLength, setDescriptionLength] = useState('Medium');
  const [language, setLanguage] = useState('English');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const { models, selectedModel, setSelectedModel } = useModels();
  const [resultNote, setResultNote] = useState<string | null>(result && 'From your history');

  useEffect(() => { sessionStorage.removeItem('loadItem'); }, []); // shown once, see readSavedItem

  useEffect(() => {
    const fetchProfiles = async () => {
      try {
        const response = await api.get('/profile');
        setProfiles(response.data || []);
        if (response.data && response.data.length > 0) setSelectedProfileId(response.data[0].id);
      } catch (err) { console.error(err); }
    };
    fetchProfiles();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); 
    setIsLoading(true);
    setError(null);
    setResult(null);

    if (profiles.length > 0 && !selectedProfileId) {
        setError("Please select a Creator Profile.");
        setIsLoading(false);
        return;
    }

    try {
      const response = await api.post('/generate', 
        {
          gameName,
          profileId: selectedProfileId,
          platform,
          language,
          descriptionLength,
          model: selectedModel
        });
      
      const newResult = response.data;
      setResult(newResult);
      setResultNote(models.find(m => m.id === selectedModel)?.name || null);

      if (!newResult.saved) setError('Your content is ready, but it could not be saved to your history.');

    } catch (err) {
      setError(errorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  // Some models write line breaks as the two characters \n
  const description = result?.platformDescription?.replace(/\\n/g, '\n') ?? '';

  const writtenFor = result?.preferences?.platform || 'YouTube';
  const limits = LIMITS[writtenFor] ?? {};
  const tags = (result?.platformTags || []).join(', ');

  return (
    <div className="space-y-9 pb-10">
      <h1 className="title">Generator</h1>

      <form onSubmit={handleSubmit} className="grid gap-x-3 gap-y-5 sm:grid-cols-2 lg:grid-cols-[1.25fr_1.25fr_1fr_1fr_1fr]">
        <div className="flex flex-col gap-3 sm:col-span-full sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="gen-game" className="label">Game</label>
            <input id="gen-game" type="text" required maxLength={200} value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder="Stardew Valley" className="field min-h-[52px] text-lg sm:text-lg" />
          </div>
          <button type="submit" disabled={isLoading} className="btn btn-main min-h-[52px] px-8">{isLoading ? 'Writing' : 'Write it'}</button>
        </div>

        <div>
          <label htmlFor="gen-profile" className="label">Creator profile</label>
          <select id="gen-profile" value={selectedProfileId} onChange={(e) => setSelectedProfileId(e.target.value)} className="field">
            {profiles.length === 0 ? <option value="">None yet</option> : profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="gen-model" className="label">AI model</label>
          <select id="gen-model" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} className="field">
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="gen-platform" className="label">Platform</label>
          <select id="gen-platform" value={platform} onChange={(e) => setPlatform(e.target.value)} className="field">
            <option>YouTube</option><option>Twitch</option><option>Kick</option>
          </select>
        </div>
        <div>
          <label htmlFor="gen-language" className="label">Language</label>
          <select id="gen-language" value={language} onChange={(e) => setLanguage(e.target.value)} className="field">
            <option>English</option><option>Spanish</option><option>French</option><option>German</option>
          </select>
        </div>
        <div>
          <label htmlFor="gen-length" className="label">Description</label>
          <select id="gen-length" value={descriptionLength} onChange={(e) => setDescriptionLength(e.target.value)} className="field">
            <option>Short</option><option>Medium</option><option>Long</option>
          </select>
        </div>
      </form>

      {error && <Notice>{error}</Notice>}

      {isLoading && (
        <div role="status" className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div>
            <div className="skeleton aspect-video" />
            <p className="mt-4 text-ink-soft">Checking the game and writing your texts. This can take up to a minute.</p>
          </div>
          <div className="space-y-4"><div className="skeleton h-24" /><div className="skeleton h-48" /><div className="skeleton h-24" /></div>
        </div>
      )}

      {!result && !isLoading && !error && (
        <div className="max-w-[62ch] space-y-3 text-ink-soft">
          <p>Enter a game and you get a title, a description, tags and a plan for the thumbnail, ready to copy.</p>
          {profiles.length === 0 && <p>To make it sound like you, <Link href="/settings" className="link">create a creator profile</Link> first.</p>}
        </div>
      )}

      {result && (
        <div className="grid gap-10 border-t border-line pt-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h2 className="mb-1 text-[28px] sm:text-[32px]">{result.game}</h2>
            <p className="mb-5 text-muted">For {writtenFor}{resultNote && `. ${resultNote}`}</p>
            <VideoPreview title={result.platformTitle} overlay={overlayText(result.thumbnail)} />
            {result.thumbnail && (
              <section className="mt-9">
                <h3 className="heading mb-2">Thumbnail plan</h3>
                <p className="mb-4 max-w-[62ch] text-ink-soft">{result.thumbnail.description}</p>
                <dl className="divide-y divide-line">
                  {result.thumbnail.layers?.map((layer, i) => (
                    <div key={i} className="grid gap-x-4 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)]">
                      <dt className="font-display font-medium lowercase text-muted">{layer.type.replace(/_/g, ' ')}</dt>
                      <dd className="[overflow-wrap:anywhere]">{layer.content}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>

          <Arrive className="min-w-0 divide-y divide-line">
            <Field name="Title" text={result.platformTitle} limit={limits.title}>
              <p className="text-lg leading-snug [overflow-wrap:anywhere]">{result.platformTitle}</p>
            </Field>
            <Field name="Description" text={description} limit={limits.description}>
              <p className="whitespace-pre-wrap text-ink-soft [overflow-wrap:anywhere]">{description}</p>
            </Field>
            <Field name="Tags" text={tags} limit={limits.tags}>
              <ul className="flex flex-wrap gap-x-5 gap-y-1 text-ink-soft">
                {result.platformTags?.map((tag, i) => <li key={i} className="[overflow-wrap:anywhere]">{tag}</li>)}
              </ul>
            </Field>
          </Arrive>
        </div>
      )}
    </div>
  );
}

function Field({ name, text, limit, children }: { name: string; text: string; limit?: number; children: React.ReactNode }) {
  const length = [...text].length; // an emoji counts once
  return (
    <section className="py-6 first:pt-0">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="heading">{name}</h3>
        <span className={`tabular-nums ${limit && length > limit ? 'text-bad' : 'text-muted'}`}>
          {length.toLocaleString('en-US')} {limit ? `of ${limit.toLocaleString('en-US')}` : 'characters'}{limit && length > limit ? ', too long' : ''}
        </span>
        <div className="ml-auto"><CopyButton text={text} what={name.toLowerCase()} /></div>
      </div>
      {limit && <div className="mb-3.5"><Lane used={length} limit={limit} /></div>}
      {children}
    </section>
  );
}
