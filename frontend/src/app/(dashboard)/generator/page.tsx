'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { Search, Copy, Layers, Monitor, Globe, User, Cpu, AlertCircle, Check, AlignLeft } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import { AVAILABLE_MODELS } from '@/lib/models';
import type { GeneratorResult } from '@/types';
import { addDoc, collection, serverTimestamp } from "firebase/firestore"; 
import { db } from '@/firebase';

// --- Types ---
interface UserProfile {
  id: string;
  name: string;
}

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
  const { user } = useAuth();
  const [result, setResult] = useState(readSavedItem);
  const [gameName, setGameName] = useState(result?.preferences?.originalQuery || result?.game || searchParams.get('game') || '');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [platform, setPlatform] = useState('YouTube');
  const [descriptionLength, setDescriptionLength] = useState('Medium');
  const [language, setLanguage] = useState('English');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedModel, setSelectedModel] = useState(AVAILABLE_MODELS[0].id);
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
      setResultNote(AVAILABLE_MODELS.find(m => m.id === selectedModel)?.name || null);

      // Save to History in Firebase. The result is on screen, so do not hold it up or call it a failure.
      if (user) {
        addDoc(collection(db, 'history'), { ...newResult, uid: user.uid, createdAt: serverTimestamp() })
          .catch((err) => {
            console.error(err);
            setError('Your content is ready, but it could not be saved to your history.');
          });
      }

    } catch (err) {
      setError(errorMessage(err, 'Something went wrong. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  // Some models write line breaks as the two characters \n
  const description = result?.platformDescription?.replace(/\\n/g, '\n') ?? '';

  const copyToClipboard = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    setTimeout(() => setCopiedField(null), 2000);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in duration-500">
      
      {/* --- Header --- */}
      <div>
        <h2 className="text-3xl font-bold text-slate-100 flex items-center gap-3">
          <Search className="text-violet-400" /> Content Generator
        </h2>
        <p className="text-slate-400 mt-2">Create optimized titles, descriptions, and tags for your next video.</p>
      </div>

      {/* --- Input Form --- */}
      <div className="bg-surface border border-border backdrop-blur-md rounded-2xl p-6 shadow-xl">
        <form onSubmit={handleSubmit} className="space-y-6">
           
           {/* Game Input */}
           <div className="relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 group-focus-within:text-primary transition-colors" size={20} />
            <input 
              type="text" 
              aria-label="Game name"
              maxLength={200}
              value={gameName} 
              onChange={(e) => setGameName(e.target.value)} 
              placeholder="Enter a game name (e.g., Elden Ring, Minecraft)..." 
              required 
              className="w-full bg-[var(--bg-input)] border border-border rounded-xl py-4 pl-12 pr-4 text-lg text-slate-100 outline-none focus:border-primary focus:shadow-[0_0_15px_var(--primary-glow)] transition-all placeholder:text-slate-500"
            />
          </div>
          
          {/* Settings Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* Profile */}
            <div className="space-y-2">
              <label htmlFor="gen-profile" className="text-xs font-bold text-slate-500 uppercase ml-1">Creator Profile</label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2.5 pl-10 pr-3 text-sm text-slate-200 outline-none focus:border-primary appearance-none cursor-pointer"
                  id="gen-profile"
                  value={selectedProfileId} 
                  onChange={(e) => setSelectedProfileId(e.target.value)}
                >
                  {profiles.length === 0 ? <option>No profiles</option> : profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
            </div>

            {/* Model */}
            <div className="space-y-2">
              <label htmlFor="gen-model" className="text-xs font-bold text-slate-500 uppercase ml-1">AI Model</label>
              <div className="relative">
                <Cpu size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2.5 pl-10 pr-3 text-sm text-slate-200 outline-none focus:border-primary appearance-none cursor-pointer"
                  id="gen-model"
                  value={selectedModel} 
                  onChange={(e) => setSelectedModel(e.target.value)}
                >
                  {AVAILABLE_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>

            {/* Platform */}
            <div className="space-y-2">
              <label htmlFor="gen-platform" className="text-xs font-bold text-slate-500 uppercase ml-1">Platform</label>
              <div className="relative">
                <Monitor size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2.5 pl-10 pr-3 text-sm text-slate-200 outline-none focus:border-primary appearance-none cursor-pointer"
                  id="gen-platform"
                  value={platform} 
                  onChange={(e) => setPlatform(e.target.value)}
                >
                  <option>YouTube</option><option>Twitch</option><option>Kick</option>
                </select>
              </div>
            </div>

            {/* Language */}
            <div className="space-y-2">
              <label htmlFor="gen-language" className="text-xs font-bold text-slate-500 uppercase ml-1">Language</label>
              <div className="relative">
                <Globe size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2.5 pl-10 pr-3 text-sm text-slate-200 outline-none focus:border-primary appearance-none cursor-pointer"
                  id="gen-language"
                  value={language} 
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  <option>English</option><option>Spanish</option><option>French</option><option>German</option>
                </select>
              </div>
            </div>

            {/* Description length */}
            <div className="space-y-2">
              <label htmlFor="gen-length" className="text-xs font-bold text-slate-500 uppercase ml-1">Description</label>
              <div className="relative">
                <AlignLeft size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select 
                  id="gen-length"
                  className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2.5 pl-10 pr-3 text-sm text-slate-200 outline-none focus:border-primary appearance-none cursor-pointer"
                  value={descriptionLength} 
                  onChange={(e) => setDescriptionLength(e.target.value)}
                >
                  <option>Short</option><option>Medium</option><option>Long</option>
                </select>
              </div>
            </div>
          </div>
          
          {error && (
            <div role="alert" className="flex items-center gap-2 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400">
              <AlertCircle size={20} />
              <span>{error}</span>
            </div>
          )}

          <button 
            type="submit" 
            disabled={isLoading}
            className="w-full bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 text-white font-bold py-4 rounded-xl shadow-lg shadow-violet-500/25 transition-all active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-3 text-lg"
          >
            {isLoading ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Generating...
              </>
            ) : (
              <><Search size={20} /> Generate Content</>
            )}
          </button>
        </form>
      </div>

      {/* --- Results --- */}
      {result && (
        <div className="bg-surface border border-border backdrop-blur-md rounded-2xl p-4 md:p-8 shadow-xl space-y-8 animate-in slide-in-from-bottom-4 duration-500">
          <div className="flex items-center justify-between border-b border-border pb-4">
            <h2 className="text-2xl font-bold text-slate-100">Results: <span className="text-primary">{result.game}</span></h2>
            <span className="text-xs font-mono bg-slate-800 text-slate-400 px-2 py-1 rounded border border-slate-700">
              {resultNote}
            </span>
          </div>
          
          {/* Title */}
          <div className="space-y-2 relative group">
             <div className="text-sm font-bold text-slate-400 uppercase tracking-wide flex items-center gap-2">
               Title 
               {copiedField === 'title' && <span className="text-green-400 text-xs normal-case flex items-center gap-1"><Check size={12}/> Copied</span>}
             </div>
             <div className="relative">
                <textarea 
                  readOnly 
                  aria-label="Generated title"
                  value={result.platformTitle} 
                  rows={2} 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-xl p-4 text-lg font-medium text-slate-100 outline-none focus:border-primary resize-none"
                />
                <button 
                  onClick={() => copyToClipboard(result.platformTitle, 'title')}
                  className="absolute top-3 right-3 p-2 bg-black/20 hover:bg-primary text-slate-400 hover:text-white rounded-lg transition-colors md:opacity-0 focus:opacity-100 group-hover:opacity-100"
                  title="Copy Title"
                  aria-label="Copy title"
                >
                  <Copy size={16} />
                </button>
             </div>
          </div>
          
          {/* Thumbnail */}
          {result.thumbnail && (
             <div className="bg-[var(--bg-input)] border border-border rounded-xl p-5 space-y-3">
                <div className="text-sm font-bold text-slate-400 uppercase tracking-wide flex items-center gap-2"><Layers size={16} /> Thumbnail Plan</div>
                <div className="space-y-2">
                   <p className="text-slate-300"><strong className="text-primary">Theme:</strong> {result.thumbnail.description}</p>
                   <ul className="space-y-2 mt-2">
                      {result.thumbnail.layers?.map((l,i) => (
                        <li key={i} className="flex items-start gap-3 text-sm text-slate-400 bg-black/20 p-2 rounded-lg">
                          <span className="bg-slate-700 text-white px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider min-w-[80px] text-center">{l.type}</span>
                          <span>{l.content}</span>
                        </li>
                      ))}
                   </ul>
                </div>
             </div>
          )}

          {/* Description */}
          <div className="space-y-2 relative group">
             <div className="text-sm font-bold text-slate-400 uppercase tracking-wide flex items-center gap-2">
               Description
               {copiedField === 'desc' && <span className="text-green-400 text-xs normal-case flex items-center gap-1"><Check size={12}/> Copied</span>}
             </div>
             <div className="relative">
                <textarea 
                  readOnly 
                  aria-label="Generated description"
                  value={description} 
                  rows={10} 
                  className="w-full bg-[var(--bg-input)] border border-border rounded-xl p-4 text-sm leading-relaxed text-slate-200 outline-none focus:border-primary resize-y font-mono"
                />
                <button 
                  onClick={() => copyToClipboard(description, 'desc')}
                  className="absolute top-3 right-3 p-2 bg-black/20 hover:bg-primary text-slate-400 hover:text-white rounded-lg transition-colors md:opacity-0 focus:opacity-100 group-hover:opacity-100"
                  title="Copy Description"
                  aria-label="Copy description"
                >
                  <Copy size={16} />
                </button>
             </div>
          </div>

          {/* Tags */}
          <div className="space-y-2">
             <div className="flex items-center justify-between">
               <span className="text-sm font-bold text-slate-400 uppercase tracking-wide">Tags</span>
               <button onClick={() => copyToClipboard((result.platformTags || []).join(', '), 'tags')} className="text-xs font-bold text-primary flex items-center gap-1">
                 {copiedField === 'tags' ? <><Check size={12}/> Copied</> : <><Copy size={12}/> Copy all</>}
               </button>
             </div>
             <div className="flex flex-wrap gap-2 bg-[var(--bg-input)] border border-border rounded-xl p-4">
                {result.platformTags?.map((t,i) => (
                  <span key={i} className="bg-primary/10 border border-primary/20 text-primary px-3 py-1 rounded-full text-sm font-medium">
                    #{t}
                  </span>
                ))}
             </div>
          </div>
        </div>
      )}
    </div>
  );
}
