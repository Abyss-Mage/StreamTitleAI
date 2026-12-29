'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import OutliersTab from '@/components/discover/OutliersTab';
import KeywordsTab from '@/components/discover/KeywordsTab';
import CompetitorsTab from '@/components/discover/CompetitorsTab';
import SubscribersTab from '@/components/discover/SubscribersTab';
import Tabs from '@/components/ui/Tabs';

const TABS = [
  { id: 'outliers', label: 'Video ideas' },
  { id: 'keywords', label: 'Keywords' },
  { id: 'competitors', label: 'Competitors' },
  { id: 'subscribers', label: 'Subscribers' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export default function DiscoverPage() {
  // The home page links here with ?tab=keywords&topic=...
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<Tab>(TABS.find((tab) => tab.id === searchParams.get('tab'))?.id ?? 'outliers');

  return (
    <div className="space-y-9 pb-10">
      <h1 className="title">Discover</h1>
      <Tabs label="What to look for" items={TABS} value={activeTab} onChange={setActiveTab} />
      {activeTab === 'keywords' ? <KeywordsTab initialTopic={searchParams.get('topic') || ''} />
        : activeTab === 'competitors' ? <CompetitorsTab />
        : activeTab === 'subscribers' ? <SubscribersTab />
        : <OutliersTab />}
    </div>
  );
}
