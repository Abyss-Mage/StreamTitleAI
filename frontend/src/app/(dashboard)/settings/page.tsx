'use client';

import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import Dialog, { Confirm, type Question } from '@/components/ui/Dialog';
import Notice from '@/components/ui/Notice';

interface Profile {
  id: string;
  name: string;
  tone: string;
  voiceGuidelines: string;
  bannedWords: string[];
  defaultCTAs: string[];
  logoUrl: string;
}

type Connections = Partial<Record<string, { connected: boolean; channelName: string | null }>>;

const PLATFORMS = [
  { id: 'youtube', name: 'YouTube' },
  { id: 'twitch', name: 'Twitch' },
];
type Platform = (typeof PLATFORMS)[number];

export default function SettingsPage() {
  const { user, setUser } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null);
  const [loadError, setLoadError] = useState('');
  const [connections, setConnections] = useState<Connections>({});
  const [busy, setBusy] = useState<string | null>(null); // the platform being connected or disconnected

  const [question, setQuestion] = useState<Question | null>(null);
  const [newName, setNewName] = useState<string | null>(null); // null: the dialog is closed

  const searchParams = useSearchParams();
  const callbackHandled = useRef(false); // Lock for Strict Mode

  const currentProfile = profiles.find(p => p.id === selectedProfileId) || null;

  // --- 1. Load Data ---
  useEffect(() => {
    const loadData = async () => {
      if (!user) return;
      try {
        const [profRes, connRes] = await Promise.all([api.get('/profile'), api.get('/youtube/connections')]);
        setProfiles(profRes.data);
        if (profRes.data.length > 0) setSelectedProfileId(profRes.data[0].id);
        setConnections(prev => ({ ...connRes.data, ...prev }));
      } catch (err) {
        setLoadError(errorMessage(err, 'Could not load your settings. Please refresh the page.'));
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [user]);

  // --- 2. Coming back from Google or Twitch ---
  // state is "<platform>:<signature>". The server checks that this user started the connection.
  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const denied = searchParams.get('error');
    if (!user || (!code && !denied) || callbackHandled.current) return;
    callbackHandled.current = true; // Prevent double-execution

    const finishConnection = async () => {
      // Clean URL immediately
      window.history.replaceState(null, '', '/settings');
      const platform = PLATFORMS.find(p => state?.startsWith(`${p.id}:`));
      if (!platform || denied) {
        setMessage({ type: 'error', text: 'The account was not connected.' });
        return;
      }
      setBusy(platform.id);
      try {
        const { data } = await api.post(`/auth/connect/${platform.id}`, { code, state });
        setConnections(prev => ({ ...prev, [platform.id]: { connected: true, channelName: data.channelName } }));
        setMessage({ type: 'success', text: `${platform.name} is connected.` });
      } catch (err) {
        setMessage({ type: 'error', text: errorMessage(err, `${platform.name} connection failed. Please try again.`) });
      } finally {
        setBusy(null);
      }
    };
    finishConnection();
  }, [searchParams, user]);

  // --- 3. Connect and disconnect ---
  const handleConnect = async (platform: Platform) => {
    setBusy(platform.id);
    setMessage(null);
    try {
      const { data } = await api.post(`/auth/connect/${platform.id}/start`);
      window.location.href = data.url;
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, `Could not reach ${platform.name}. Please try again.`) });
      setBusy(null);
    }
  };

  const askDisconnect = (platform: Platform) => setQuestion({
    title: `Disconnect ${platform.name}?`, action: 'Disconnect',
    text: `Your ${platform.name} numbers no longer appear here. Your channel itself does not change.`,
    failed: `${platform.name} is still connected. Please try again.`,
    run: async () => {
      await api.delete(`/auth/connect/${platform.id}`);
      setConnections(prev => ({ ...prev, [platform.id]: { connected: false, channelName: null } }));
      setMessage({ type: 'success', text: `${platform.name} is disconnected.` });
    },
  });

  const askSignOutEverywhere = () => setQuestion({
    title: 'Sign out on all devices?', action: 'Sign out everywhere',
    text: 'You are signed out here too and have to log in again.',
    failed: 'You are still signed in. Please try again.',
    run: async () => { await api.post('/auth/logout-all'); setUser(null); },
  });

  // --- CRUD Handlers ---
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) return;
    setIsSaving(true);
    setMessage(null);
    try {
      await api.put(`/profile/${currentProfile.id}`, currentProfile);
      setMessage({ type: 'success', text: 'Profile saved.' });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Save failed. Please try again.') });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setMessage(null);
    try {
      const res = await api.post('/profile', { name: newName });
      setProfiles([...profiles, res.data]);
      setSelectedProfileId(res.data.id);
      setMessage({ type: 'success', text: 'Profile created.' });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Could not create the profile. Please try again.') });
    } finally {
      setIsSaving(false);
      setNewName(null);
    }
  };

  const askDelete = (profile: Profile) => setQuestion({
    title: 'Delete this profile?', action: 'Delete',
    text: `"${profile.name}" is deleted with its tone, guidelines and links. This cannot be undone.`,
    failed: 'The profile was not deleted. Please try again.',
    run: async () => {
      await api.delete(`/profile/${profile.id}`);
      const remaining = profiles.filter(p => p.id !== profile.id);
      setProfiles(remaining);
      setSelectedProfileId(remaining[0]?.id || null);
      setMessage({ type: 'success', text: 'Profile deleted.' });
    },
  });

  const updateField = (field: keyof Profile, value: string | string[]) => {
    if (!selectedProfileId) return;
    setProfiles(profiles.map(p => p.id === selectedProfileId ? { ...p, [field]: value } : p));
  };

  if (loading) return <div role="status" aria-label="Loading your settings" className="space-y-9"><h1 className="title">Settings</h1><div className="skeleton h-40" /><div className="skeleton h-80" /></div>;
  if (loadError) return <div className="space-y-9"><h1 className="title">Settings</h1><Notice>{loadError}</Notice></div>;

  const input = (field: 'name' | 'tone' | 'logoUrl', label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`profile-${field}`} className="label">{label}</label>
      <input id={`profile-${field}`} type="text" value={currentProfile![field]} onChange={e => updateField(field, e.target.value)} className="field" {...more} />
    </div>
  );
  const lines = (field: 'bannedWords' | 'defaultCTAs', label: string, hint: string) => (
    <div>
      <label htmlFor={`profile-${field}`} className="label">{label}</label>
      <textarea id={`profile-${field}`} rows={4} aria-describedby={`${field}-hint`} value={currentProfile![field].join('\n')} onChange={e => updateField(field, e.target.value.split('\n'))} className="field" />
      <p id={`${field}-hint`} className="mt-1.5 text-sm text-muted">{hint}</p>
    </div>
  );

  return (
    <div className="pb-10">
      <h1 className="title mb-9">Settings</h1>
      {message && <div className="sticky top-0 z-10 mb-8"><Notice key={message.text} ok={message.type === 'success'}>{message.text}</Notice></div>}

      <div className="divide-y divide-line border-t border-line">
        <Section title="Connections" text="Read only. We show your numbers and videos and never change anything on your channel.">
          <ul className="space-y-5">
            {PLATFORMS.map((platform) => {
              const connection = connections[platform.id];
              return (
                <li key={platform.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                  <div className="min-w-0">
                    <h3 className="text-lg">{platform.name}</h3>
                    <p className="text-muted [overflow-wrap:anywhere]">{connection?.connected ? `Connected as ${connection.channelName || 'your channel'}` : 'Not connected'}</p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {connection?.connected && <button type="button" onClick={() => askDisconnect(platform)} disabled={!!busy} className="btn btn-bad">Disconnect</button>}
                    <button type="button" onClick={() => handleConnect(platform)} disabled={!!busy} className="btn">
                      {busy === platform.id ? 'Please wait' : connection?.connected ? 'Reconnect' : 'Connect'}<span className="sr-only"> {platform.name}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section title="Creator profile" text="How your channel sounds. The generator and the coach write in this voice.">
          <div className="flex flex-wrap gap-3">
            {profiles.length > 0 && (
              <select aria-label="Creator profile" value={selectedProfileId || ''} onChange={(e) => setSelectedProfileId(e.target.value)} className="field min-w-[180px] flex-1">
                {profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <button type="button" onClick={() => setNewName('')} className={`btn ${currentProfile ? '' : 'btn-main'}`}>New profile</button>
            {currentProfile && <button type="button" onClick={() => askDelete(currentProfile)} className="btn btn-bad">Delete<span className="sr-only"> profile</span></button>}
          </div>

          {currentProfile && (
            <form onSubmit={handleSave} className="mt-7 space-y-6">
              <div className="grid gap-6 sm:grid-cols-2">
                {input('name', 'Name', { required: true, maxLength: 100 })}
                {input('tone', 'Tone', { placeholder: 'Funny, a bit chaotic', maxLength: 500 })}
              </div>
              <div>
                <label htmlFor="profile-voiceGuidelines" className="label">Voice guidelines</label>
                <textarea id="profile-voiceGuidelines" rows={4} maxLength={5000} value={currentProfile.voiceGuidelines} onChange={e => updateField('voiceGuidelines', e.target.value)} placeholder="I talk to viewers like friends and never use clickbait." className="field" />
              </div>
              <div className="grid gap-6 sm:grid-cols-2">
                {lines('bannedWords', 'Words to avoid', 'One word per line.')}
                {lines('defaultCTAs', 'Links for every description', 'One link per line.')}
              </div>
              {input('logoUrl', 'Logo address', { type: 'url', placeholder: 'https://', maxLength: 2000 })}
              <button type="submit" disabled={isSaving} className="btn btn-main">{isSaving ? 'Saving' : 'Save profile'}</button>
            </form>
          )}
        </Section>

        <Section title="Account" text={user?.email ?? ''}>
          <button type="button" onClick={askSignOutEverywhere} className="btn btn-bad">Sign out on all devices</button>
        </Section>
      </div>

      {question && <Confirm question={question} onClose={() => setQuestion(null)} />}
      {newName !== null && (
        <Dialog title="New profile" onClose={() => setNewName(null)}>
          <form onSubmit={handleCreate} className="space-y-5">
            <div>
              <label htmlFor="new-profile" className="label">Name</label>
              <input id="new-profile" type="text" autoFocus required maxLength={100} value={newName} onChange={(e) => setNewName(e.target.value)} className="field" />
            </div>
            <button type="submit" disabled={isSaving} className="btn btn-main">{isSaving ? 'Creating' : 'Create profile'}</button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-x-12 gap-y-6 py-9 lg:grid-cols-[260px_minmax(0,1fr)]">
      <div className="min-w-0">
        <h2 className="heading mb-2">{title}</h2>
        <p className="max-w-[48ch] text-muted [overflow-wrap:anywhere]">{text}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
