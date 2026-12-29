'use client';

import { useState, useEffect } from 'react';
import { Check, Zap, Star, Key } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';

interface Plan {
  isPro: boolean;
  isBetaTester: boolean;
  generationsUsedToday: number;
  dailyGenerationLimit: number | null;
}

export default function PricingPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [bypassCode, setBypassCode] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get('/stripe/plan').then(({ data }) => setPlan(data)).catch(console.error);
  }, [user]);

  const handleSubscribe = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const { data } = await api.post('/stripe/create-checkout-session');
      // Redirect to Stripe
      window.location.href = data.url;
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error, 'Could not start the checkout. Please try again.') });
      setLoading(false);
    }
  };

  const handleBypass = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);
    try {
      await api.post('/stripe/bypass', { code: bypassCode.trim() });
      const { data } = await api.get('/stripe/plan');
      setPlan(data);
      setBypassCode('');
      setMessage({ ok: true, text: 'Beta access granted. All Pro features are unlocked.' });
    } catch (error) {
      setMessage({ ok: false, text: errorMessage(error, 'Could not check the code. Please try again.') });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-4 md:py-12 animate-in fade-in duration-500 pb-20">
      <div className="text-center mb-8 md:mb-16">
        <h1 className="text-4xl font-extrabold text-slate-100 mb-4">Upgrade Your Content Game</h1>
        <p className="text-xl text-slate-400">Unlock the full power of AI optimization and coaching.</p>
      </div>

      {message && (
        <p role="alert" className={`max-w-4xl mx-auto mb-8 p-4 rounded-xl text-center ${message.ok ? 'bg-green-500/10 text-green-400' : 'bg-red-500/10 text-red-400'}`}>
          {message.text}
        </p>
      )}

      <div className="grid md:grid-cols-2 gap-8 max-w-4xl mx-auto">
        
        {/* Free Plan */}
        <div className="bg-surface border border-border rounded-2xl p-8 flex flex-col">
          <div className="mb-4">
            <span className="bg-slate-700 text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider">Starter</span>
          </div>
          <h2 className="text-3xl font-bold text-slate-100 mb-2">Free</h2>
          <p className="text-slate-400 mb-8">Perfect for getting started.</p>
          
          <ul className="space-y-4 flex-1 mb-8">
            <li className="flex items-center gap-3 text-slate-300"><Check size={20} className="text-green-400" /> 5 AI Generations / day</li>
            <li className="flex items-center gap-3 text-slate-300"><Check size={20} className="text-green-400" /> Basic Outlier Ideas</li>
            <li className="flex items-center gap-3 text-slate-300"><Check size={20} className="text-green-400" /> 1 Creator Profile</li>
          </ul>

          {plan && !plan.isPro && (
            <p className="w-full py-4 rounded-xl border border-border bg-[var(--bg-input)] text-slate-300 font-bold text-center">
              Current plan: {plan.generationsUsedToday} of {plan.dailyGenerationLimit} used today
            </p>
          )}
        </div>

        {/* Pro Plan */}
        <div className="bg-gradient-to-b from-violet-900/20 to-surface border border-violet-500/30 rounded-2xl p-8 flex flex-col relative overflow-hidden shadow-2xl">
          <div className="absolute top-0 right-0 bg-violet-600 text-white text-xs font-bold px-4 py-1 rounded-bl-xl">POPULAR</div>
          
          <div className="mb-4">
            <span className="bg-violet-600 text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider flex items-center gap-1 w-fit">
              <Star size={12} fill="white" /> Pro
            </span>
          </div>
          <h2 className="text-3xl font-bold text-slate-100 mb-2">$19<span className="text-lg text-slate-400 font-normal">/month</span></h2>
          <p className="text-slate-400 mb-8">For serious creators.</p>
          
          <ul className="space-y-4 flex-1 mb-8">
            <li className="flex items-center gap-3 text-slate-100"><Check size={20} className="text-violet-400" /> <strong>Unlimited</strong> Generations</li>
            <li className="flex items-center gap-3 text-slate-100"><Check size={20} className="text-violet-400" /> <strong>AI Coach</strong> Access</li>
            <li className="flex items-center gap-3 text-slate-100"><Check size={20} className="text-violet-400" /> Competitor Analysis</li>
            <li className="flex items-center gap-3 text-slate-100"><Check size={20} className="text-violet-400" /> Unlimited Profiles</li>
          </ul>

          <button 
            onClick={handleSubscribe}
            disabled={loading || plan?.isPro}
            className="w-full py-4 rounded-xl bg-white text-violet-900 font-bold hover:bg-slate-200 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {plan?.isPro ? (plan.isBetaTester ? 'Active: Beta Tester' : 'Current Plan') : loading ? 'Please wait...' : 'Upgrade Now'} <Zap size={20} fill="currentColor" />
          </button>
        </div>

      </div>

      {/* Tester Bypass Section */}
      <div className="max-w-md mx-auto mt-16 pt-8 border-t border-white/5 text-center">
        <p className="text-slate-500 text-sm mb-4 flex items-center justify-center gap-2">
          <Key size={14} /> Have a Beta Tester code?
        </p>
        <form onSubmit={handleBypass} className="flex gap-2">
          <div className="relative flex-1">
            <input 
              type="text" 
              aria-label="Beta tester code"
              value={bypassCode}
              onChange={(e) => setBypassCode(e.target.value)}
              placeholder="Enter Code" 
              className="w-full bg-[var(--bg-input)] border border-border rounded-lg py-2 px-3 text-sm text-slate-200 outline-none focus:border-primary transition-all placeholder:text-slate-600"
            />
          </div>
          <button 
            type="submit" 
            disabled={loading || !bypassCode}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-bold rounded-lg transition-colors disabled:opacity-50"
          >
            Redeem
          </button>
        </form>
      </div>
    </div>
  );
}
