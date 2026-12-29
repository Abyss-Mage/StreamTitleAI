'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Send } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage, errorCode } from '@/lib/api';
import { useModels } from '@/lib/useModels';
import { gsap, reducedMotion, useGSAP } from '@/lib/motion';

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
    { role: 'ai', text: "Ask me anything about your channel: what to make next, how to open a video, or why one did not work." }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const { models, selectedModel, setSelectedModel } = useModels();
  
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

  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [messages, isLoading]);
  // The newest message comes in from the side of the one who wrote it
  useGSAP(() => {
    if (messages.length < 2 || reducedMotion()) return;
    const newest = log.current!.querySelector('[data-message]:nth-last-child(1 of [data-message])');
    gsap.from(newest, { x: messages.at(-1)!.role === 'user' ? 24 : -24, opacity: 0, duration: 0.3, clearProps: 'transform,opacity' });
  }, [messages.length]);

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
    <div className="flex h-full min-h-[26rem] flex-col">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <h1 className="title">AI Coach</h1>
        <div className="flex w-full gap-3 sm:w-auto">
          <select aria-label="AI model" value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)} className="field flex-1 sm:w-52">
            {models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <select aria-label="Creator profile" value={selectedProfileId} onChange={(e) => setSelectedProfileId(e.target.value)} className="field flex-1 sm:w-52">
            {profiles.length === 0 ? <option value="">No profile yet</option> : profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      </div>

      <div ref={log} role="log" aria-label="Conversation" tabIndex={0} className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-clip border-t border-line py-6">
        {messages.map((msg, idx) => (
          <div key={idx} data-message className={msg.role === 'user' ? 'ml-auto w-fit max-w-[85%] rounded-2xl bg-accent px-4 py-3 text-accent-ink sm:max-w-[60ch]' : `max-w-[68ch] ${msg.failed ? 'text-bad' : ''}`}>
            <span className="sr-only">{msg.role === 'user' ? 'You: ' : 'Coach: '}</span>
            <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{msg.text}</span>
            {msg.upgrade && <> <Link href="/pricing" className="link">See plans</Link></>}
          </div>
        ))}
        {isLoading && <p className="animate-pulse text-muted">The coach is writing</p>}
        <div ref={chatEndRef} />
      </div>

      <form onSubmit={handleSend} className="flex gap-3 pb-1 pt-3">
        <input type="text" aria-label="Message to the coach" maxLength={4000} value={input} onChange={(e) => setInput(e.target.value)} placeholder="What should I make this week?" className="field min-h-[52px] flex-1 px-5" />
        <button type="submit" disabled={isLoading || !input.trim()} className="btn btn-main min-h-[52px]"><Send size={17} /><span className="max-sm:sr-only">Send</span></button>
      </form>
    </div>
  );
}
