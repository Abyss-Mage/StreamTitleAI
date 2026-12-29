'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Send, User, Cpu, Loader, MessageSquare } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage, errorCode } from '@/lib/api';
import { AVAILABLE_MODELS } from '@/lib/models';

// --- Types ---
interface Message {
  role: 'user' | 'ai';
  text: string;
  failed?: boolean; // an error shown in the chat, not part of the conversation
  upgrade?: boolean;
}

interface Profile {
  id: string;
  name: string;
}

export default function CoachPage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<Message[]>([
    { role: 'ai', text: "Hello! I'm your AI Coach. Select a profile and model above, then ask me anything about your content strategy!" }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [selectedModel, setSelectedModel] = useState(AVAILABLE_MODELS[0].id);
  
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const fetchProfiles = async () => {
      try {
        const response = await api.get('/profile');
        setProfiles(response.data || []);
        if (response.data.length > 0) setSelectedProfileId(response.data[0].id);
      } catch (err) { console.error(err); }
    };
    if (user) fetchProfiles();
  }, [user]);

  // Auto-scroll
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const userMsg: Message = { role: 'user', text: input };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await api.post('/ai/coach', 
        { 
          messages: [...messages.filter(m => !m.failed), userMsg].slice(-20),
          profileId: selectedProfileId,
          model: selectedModel 
        });
      setMessages(prev => [...prev, { role: 'ai', text: response.data.reply }]);
    } catch (err) {
      setMessages(prev => [...prev.slice(0, -1), { ...userMsg, failed: true }, {
        role: 'ai', failed: true, upgrade: errorCode(err) === 'upgrade',
        text: errorMessage(err, 'The coach did not answer. Please try again.')
      }]);
      setInput(prev => prev || userMsg.text); // so it can be sent again
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="h-full min-h-[28rem] flex flex-col max-w-5xl mx-auto animate-in fade-in duration-500">
      
      {/* Header & Controls */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 mb-4">
        <h2 className="text-2xl font-bold text-slate-100 flex items-center gap-2">
          <MessageSquare className="text-violet-400" /> AI Coach
        </h2>
        
        <div className="flex gap-3 w-full md:w-auto">
          <select 
            className="flex-1 min-w-0 md:w-48 bg-surface border border-border rounded-lg py-2 px-3 text-sm text-slate-200 outline-none focus:border-primary cursor-pointer"
            aria-label="AI model"
            value={selectedModel} 
            onChange={(e) => setSelectedModel(e.target.value)}
          >
            {AVAILABLE_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>

          <select 
            className="flex-1 min-w-0 md:w-48 bg-surface border border-border rounded-lg py-2 px-3 text-sm text-slate-200 outline-none focus:border-primary cursor-pointer"
            aria-label="Creator profile"
            value={selectedProfileId} 
            onChange={(e) => setSelectedProfileId(e.target.value)}
          >
            {profiles.length === 0 ? <option>No Profiles</option> : profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {/* Chat Container */}
      <div className="flex-1 bg-surface border border-border backdrop-blur-md rounded-2xl overflow-hidden flex flex-col shadow-xl">
        
        {/* Messages Window */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6" aria-live="polite">
          {messages.map((msg, idx) => (
            <div key={idx} className={`flex gap-4 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
              {/* Avatar */}
              <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 shadow-lg ${
                msg.role === 'ai' 
                  ? 'bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white' 
                  : 'bg-surface border border-border text-slate-400'
              }`}>
                {msg.role === 'ai' ? <Cpu size={20} /> : <User size={20} />}
              </div>
              
              {/* Bubble */}
              <div className={`max-w-[80%] p-4 rounded-2xl text-sm leading-relaxed shadow-md ${
                msg.role === 'ai' 
                  ? 'bg-[var(--bg-input)] border border-border text-slate-200 rounded-tl-sm' 
                  : 'bg-primary text-white rounded-tr-sm'
              }`}>
                <div className="whitespace-pre-wrap">{msg.text}</div>
                {msg.upgrade && <Link href="/pricing" className="mt-2 inline-block font-bold text-primary underline">See plans</Link>}
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex gap-4">
               <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white flex items-center justify-center flex-shrink-0">
                  <Cpu size={20} />
               </div>
               <div className="bg-[var(--bg-input)] border border-border p-4 rounded-2xl rounded-tl-sm flex items-center gap-2">
                 <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{animationDelay: '0ms'}}></span>
                 <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{animationDelay: '150ms'}}></span>
                 <span className="w-2 h-2 bg-slate-400 rounded-full animate-bounce" style={{animationDelay: '300ms'}}></span>
               </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Input Area */}
        <form onSubmit={handleSend} className="p-4 bg-[var(--bg-color)] border-t border-border flex gap-3">
          <input 
            type="text"
            aria-label="Message to the coach"
            maxLength={4000}
            value={input} 
            onChange={(e) => setInput(e.target.value)} 
            placeholder="Ask for advice, script ideas, or channel analysis..." 
            className="flex-1 min-w-0 bg-[var(--bg-input)] border border-border rounded-xl px-4 py-3 text-slate-200 outline-none focus:border-primary focus:shadow-[0_0_10px_var(--primary-glow)] transition-all"
          />
          <button 
            type="submit" 
            aria-label="Send"
            disabled={isLoading || !input.trim()}
            className="w-14 h-14 rounded-xl bg-primary hover:bg-violet-500 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? <Loader size={20} className="animate-spin" /> : <Send size={20} />}
          </button>
        </form>

      </div>
    </div>
  );
}
