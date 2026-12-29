'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Menu } from 'react-feather';
import { useAuth } from '@/components/AuthProvider';
import Sidebar from '@/components/Sidebar';
import Mark from '@/components/ui/Mark';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setIsMenuOpen(false), []);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  if (loading || !user) return null;

  return (
    <div className="flex h-dvh w-full">
      <Sidebar isOpen={isMenuOpen} onClose={closeMenu} />

      <div inert={isMenuOpen} className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-line px-4 py-2 md:hidden">
          <Link href="/home" className="flex items-center gap-2.5 font-display text-xl font-medium lowercase tracking-tight"><Mark />StreamTitle.AI</Link>
          <button type="button" onClick={() => setIsMenuOpen(true)} aria-label="Open menu" aria-expanded={isMenuOpen} className="btn btn-icon"><Menu size={18} /></button>
        </header>

        {/* A new page starts at the top */}
        <main key={pathname} className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-9">
          <div className="mx-auto h-full max-w-[1120px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
