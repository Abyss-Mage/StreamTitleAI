'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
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
    <div role="status" className="flex max-w-[60ch] flex-col items-start gap-6 pt-[10vh]">
      <h1 className="title">{isPro ? 'You have Pro now' : 'Confirming your payment'}</h1>
      <p className="text-lg text-ink-soft">
        {isPro
          ? 'Thank you for supporting StreamTitle.AI. The daily limit is gone and the AI Coach is open.'
          : checks < 15
            ? 'This usually takes a few seconds.'
            : 'We have not received the confirmation yet. Your Pro features unlock as soon as it arrives. If you were charged and nothing changes, send us a message through Feedback.'}
      </p>
      <Link href="/home" className="btn btn-main">Go to home</Link>
    </div>
  );
}
