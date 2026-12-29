'use client';

import { useState, useEffect } from 'react';
import { Check } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api, errorMessage } from '@/lib/api';
import Arrive from '@/components/ui/Arrive';
import Lane from '@/components/ui/Lane';
import Notice from '@/components/ui/Notice';

const FREE = ['5 AI generations a day', '1 creator profile', 'Video ideas and keywords'];
const PRO = ['No daily limit', 'Any number of creator profiles', 'The AI Coach', 'Competitor analysis'];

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
    <div className="space-y-9 pb-10">
      <h1 className="title">Pricing</h1>
      {message && <Notice ok={message.ok}>{message.text}</Notice>}

      <Arrive className="grid gap-4 md:grid-cols-[1fr_1.25fr]">
        <section className="panel flex flex-col gap-7 sm:p-8">
          <h2 className="heading">Free</h2>
          <p className="font-display text-[56px] font-light leading-none tabular-nums">$0</p>
          <Features items={FREE} />
          {plan && !plan.isPro && plan.dailyGenerationLimit !== null && (
            <div className="mt-auto space-y-2">
              <p>Your plan. {plan.generationsUsedToday} of {plan.dailyGenerationLimit} used today.</p>
              <Lane used={plan.generationsUsedToday} limit={plan.dailyGenerationLimit} />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-7 rounded-2xl bg-field p-5 text-field-ink sm:p-8">
          <h2 className="heading">Pro</h2>
          <p className="font-display text-[56px] font-light leading-none tabular-nums">$19 <span className="text-xl font-medium">a month</span></p>
          <Features items={PRO} />
          <button
            type="button" onClick={handleSubscribe} disabled={loading || plan?.isPro}
            className="btn mt-auto border-transparent bg-field-ink text-field-deep disabled:bg-transparent disabled:text-current disabled:border-current"
          >
            {plan?.isPro ? (plan.isBetaTester ? 'Active, as a beta tester' : 'Your plan') : loading ? 'Please wait' : 'Upgrade to Pro'}
          </button>
        </section>
      </Arrive>

      <form onSubmit={handleBypass} className="max-w-md">
        <label htmlFor="beta-code" className="label">Beta tester code</label>
        <div className="flex gap-3">
          <input id="beta-code" type="text" autoComplete="off" value={bypassCode} onChange={(e) => setBypassCode(e.target.value)} className="field" />
          <button type="submit" disabled={loading || !bypassCode} className="btn">Redeem</button>
        </div>
      </form>
    </div>
  );
}

function Features({ items }: { items: string[] }) {
  return <ul className="space-y-2.5 text-base">{items.map((item) => <li key={item} className="flex gap-3"><Check size={18} aria-hidden="true" className="mt-[3px] shrink-0" />{item}</li>)}</ul>;
}
