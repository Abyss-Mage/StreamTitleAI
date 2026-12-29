'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle, ArrowRight, Clock } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import { api } from '@/lib/api';

export default function PaymentSuccessPage() {
  const { user } = useAuth();
  const [isPro, setIsPro] = useState(false);
  const [checks, setChecks] = useState(0);

  // Stripe tells our server about the payment separately, usually within seconds: look a few times.
  useEffect(() => {
    if (!user || isPro || checks >= 15) return;
    const timer = setTimeout(async () => {
      const plan = await api.get('/stripe/plan').catch(() => null);
      if (plan?.data.isPro) setIsPro(true);
      else setChecks(checks + 1);
    }, checks === 0 ? 0 : 2000);
    return () => clearTimeout(timer);
  }, [user, isPro, checks]);

  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center text-center p-4" role="status">
      <div className="w-20 h-20 bg-green-500/20 text-green-400 rounded-full flex items-center justify-center mb-6">
        {isPro ? <CheckCircle size={40} /> : <Clock size={40} />}
      </div>
      <h1 className="text-3xl font-bold text-slate-100 mb-2">{isPro ? 'Upgrade Successful!' : 'Confirming your payment...'}</h1>
      <p className="text-slate-400 max-w-md mb-8">
        {isPro
          ? 'Thank you for supporting StreamTitle.AI. Your Pro features have been unlocked.'
          : checks < 15
            ? 'This usually takes a few seconds.'
            : 'We have not received the confirmation yet. Your Pro features unlock as soon as it arrives. If you were charged and nothing changes, send us a message through Feedback.'}
      </p>
      
      <Link href="/home" className="px-8 py-3 bg-primary text-white font-bold rounded-xl hover:bg-violet-500 transition-colors flex items-center gap-2">
        Go to Dashboard <ArrowRight size={20} />
      </Link>
    </div>
  );
}
