'use client';

import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { 
  Loader, AlertCircle, Save, 
  Edit3, Volume2, Slash, Link, CheckCircle, Image as ImageIcon,
  Youtube, Twitch, Check, X, Plus, Trash
} from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';

// --- Types ---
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
  { id: 'youtube', name: 'YouTube', icon: Youtube, color: 'bg-red-500/10 text-red-500' },
  { id: 'twitch', name: 'Twitch', icon: Twitch, color: 'bg-purple-500/10 text-purple-500' },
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
        setMessage({ type: 'success', text: `${platform.name} connected successfully!` });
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

  const handleDisconnect = async (platform: Platform) => {
    if (!confirm(`Disconnect ${platform.name}?`)) return;
    setBusy(platform.id);
    setMessage(null);
    try {
      await api.delete(`/auth/connect/${platform.id}`);
      setConnections(prev => ({ ...prev, [platform.id]: { connected: false, channelName: null } }));
      setMessage({ type: 'success', text: `${platform.name} disconnected.` });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, `Could not disconnect ${platform.name}. Please try again.`) });
    } finally {
      setBusy(null);
    }
  };

  const handleSignOutEverywhere = async () => {
    if (!confirm('Sign out on all devices, including this one?')) return;
    try {
      await api.post('/auth/logout-all');
      setUser(null);
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Could not sign out. Please try again.') });
    }
  };

  // --- CRUD Handlers ---
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) return;
    setIsSaving(true);
    setMessage(null);
    try {
      await api.put(`/profile/${currentProfile.id}`, currentProfile);
      setMessage({ type: 'success', text: "Profile saved!" });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Save failed. Please try again.') });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreate = async () => {
    const name = prompt("Profile Name:");
    if (!name) return;
    setIsSaving(true);
    try {
      const res = await api.post('/profile', { name });
      setProfiles([...profiles, res.data]);
      setSelectedProfileId(res.data.id);
      setMessage({ type: 'success', text: "Profile created." });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Could not create the profile. Please try again.') });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!currentProfile || !confirm("Delete this profile?")) return;
    setIsSaving(true);
    try {
      await api.delete(`/profile/${currentProfile.id}`);
      const remaining = profiles.filter(p => p.id !== currentProfile.id);
      setProfiles(remaining);
      setSelectedProfileId(remaining[0]?.id || null);
      setMessage({ type: 'success', text: "Profile deleted." });
    } catch (err) {
      setMessage({ type: 'error', text: errorMessage(err, 'Could not delete the profile. Please try again.') });
    } finally {
      setIsSaving(false);
    }
  };

  const updateField = (field: keyof Profile, value: string | string[]) => {
    if (!selectedProfileId) return;
    setProfiles(profiles.map(p => p.id === selectedProfileId ? { ...p, [field]: value } : p));
  };

  if (loading) return <div className="p-8 text-center text-slate-400">Loading settings...</div>;
  if (loadError) return <div role="alert" className="p-8 text-center text-red-400">{loadError}</div>;

  return (
    <div className="max-w-3xl mx-auto space-y-8 animate-in fade-in duration-500 pb-20">
      {message && (
        <div role="alert" className={`p-3 rounded-lg flex items-center gap-2 text-sm ${message.type === 'success' ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'}`}>
          {message.type === 'success' ? <CheckCircle size={16} /> : <AlertCircle size={16} />}
          {message.text}
        </div>
      )}

      {/* Connections Card */}
      <div className="bg-surface border border-border backdrop-blur-md rounded-2xl p-6 shadow-xl">
        <h2 className="text-xl font-bold text-slate-100 mb-4 flex items-center gap-2"><Link size={20} /> Connections</h2>
        <div className="space-y-3">
          {PLATFORMS.map((platform) => {
            const connection = connections[platform.id];
            return (
              <div key={platform.id} className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-input)] p-4 rounded-xl border border-border">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-2 rounded-lg ${platform.color}`}><platform.icon size={20} /></div>
                  <div className="min-w-0">
                    <strong className="block text-slate-200">{platform.name}</strong>
                    {connection?.connected ? (
                      <span className="text-xs text-green-400 flex items-center gap-1"><Check size={12} /> Connected as {connection.channelName}</span>
                    ) : (
                      <span className="text-xs text-slate-500 flex items-center gap-1"><X size={12} /> Disconnected</span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2">
                  {connection?.connected && (
                    <button onClick={() => handleDisconnect(platform)} disabled={!!busy} className="px-4 py-2 border border-border hover:border-red-500 text-slate-300 text-sm font-bold rounded-lg transition-colors disabled:opacity-50">
                      Disconnect
                    </button>
                  )}
                  <button onClick={() => handleConnect(platform)} disabled={!!busy} className="px-4 py-2 bg-primary hover:bg-violet-500 text-white text-sm font-bold rounded-lg transition-colors disabled:opacity-50">
                    {busy === platform.id ? 'Please wait...' : connection?.connected ? 'Reconnect' : 'Connect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Profile Manager */}
      <div className="bg-surface border border-border backdrop-blur-md rounded-2xl p-6 shadow-xl">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-slate-100 flex items-center gap-2"><Edit3 size={20} /> Creator Profiles</h2>
          <div className="flex gap-2">
             <button onClick={handleCreate} className="p-2 bg-surface border border-border hover:border-primary hover:text-primary rounded-lg transition-colors" title="New Profile" aria-label="New profile"><Plus size={18} /></button>
             <button onClick={handleDelete} disabled={!currentProfile} className="p-2 bg-surface border border-border hover:border-red-500 hover:text-red-500 rounded-lg transition-colors disabled:opacity-50" title="Delete Profile" aria-label="Delete profile"><Trash size={18} /></button>
          </div>
        </div>

        <div className="mb-8">
          <select 
            className="w-full bg-[var(--bg-input)] border border-border rounded-xl p-3 text-slate-200 outline-none focus:border-primary cursor-pointer"
            aria-label="Creator profile"
            value={selectedProfileId || ''}
            onChange={(e) => setSelectedProfileId(e.target.value)}
          >
            {profiles.length === 0 ? <option value="">No profiles created</option> : profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>

        {currentProfile ? (
          <form onSubmit={handleSave} className="space-y-6">
             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
               <div className="space-y-2">
                 <label htmlFor="profile-name" className="text-xs font-bold text-slate-500 uppercase">Profile Name</label>
                 <input id="profile-name" required type="text" value={currentProfile.name} onChange={e => updateField('name', e.target.value)} className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary" />
               </div>
               <div className="space-y-2">
                 <label htmlFor="profile-tone" className="text-xs font-bold text-slate-500 uppercase">Tone</label>
                 <input id="profile-tone" type="text" value={currentProfile.tone} onChange={e => updateField('tone', e.target.value)} placeholder="e.g. Funny, chaotic" className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary" />
               </div>
             </div>

             <div className="space-y-2">
                <label htmlFor="profile-logoUrl" className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2"><ImageIcon size={14}/> Logo Address</label>
                <input id="profile-logoUrl" type="url" value={currentProfile.logoUrl} onChange={e => updateField('logoUrl', e.target.value)} placeholder="https://..." className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary" />
             </div>

             <div className="space-y-2">
                <label htmlFor="profile-voiceGuidelines" className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2"><Volume2 size={14}/> Voice Guidelines</label>
                <textarea 
                  rows={3} 
                  id="profile-voiceGuidelines"
                  value={currentProfile.voiceGuidelines} 
                  onChange={e => updateField('voiceGuidelines', e.target.value)}
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary resize-none"
                />
             </div>

             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-2">
                  <label htmlFor="profile-bannedWords" className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2"><Slash size={14}/> Banned Words</label>
                  <textarea 
                    rows={4} 
                    id="profile-bannedWords"
                  value={currentProfile.bannedWords.join('\n')} 
                    onChange={e => updateField('bannedWords', e.target.value.split('\n'))}
                    className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary resize-none"
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor="profile-defaultCTAs" className="text-xs font-bold text-slate-500 uppercase flex items-center gap-2"><Link size={14}/> Default Links</label>
                  <textarea 
                    rows={4} 
                    id="profile-defaultCTAs"
                  value={currentProfile.defaultCTAs.join('\n')} 
                    onChange={e => updateField('defaultCTAs', e.target.value.split('\n'))}
                    className="w-full bg-[var(--bg-input)] border border-border rounded-lg p-3 text-slate-200 outline-none focus:border-primary resize-none"
                  />
                </div>
             </div>

             <div className="pt-4 border-t border-border">
                <button type="submit" disabled={isSaving} className="w-full bg-primary hover:bg-violet-500 text-white font-bold py-3 rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                  {isSaving ? <Loader size={18} className="animate-spin" /> : <><Save size={18} /> Save Changes</>}
                </button>
             </div>
          </form>
        ) : (
          <div className="text-center py-10 text-slate-500">Create a profile to get started.</div>
        )}
      </div>

      {/* Account */}
      <div className="bg-surface border border-border backdrop-blur-md rounded-2xl p-6 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-100">Account</h2>
          <p className="text-sm text-slate-400 truncate">{user?.email}</p>
        </div>
        <button onClick={handleSignOutEverywhere} className="px-4 py-2 border border-border hover:border-red-500 text-slate-300 text-sm font-bold rounded-lg transition-colors">
          Sign out on all devices
        </button>
      </div>
    </div>
  );
}
