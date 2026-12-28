'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Brain, User as UserIcon, LogOut, LayoutDashboard, Sparkles, History,
  Menu, X, ChevronDown, Target,
} from 'lucide-react';
import { Skeleton } from '@/components/ui';
import { fetchSessionUser, invalidateClientSession, type ClientSessionUser as AuthUserState } from '@/lib/client-session';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/mastery', label: 'Mastery', Icon: Target },
  { href: '/history', label: 'History', Icon: History },
  { href: '/#upload', label: 'Upload Resume', Icon: Sparkles },
];

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUserState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [showDropdown, setShowDropdown] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetchSessionUser()
      .then((data) => {
        if (cancelled) return;
        setUser(data.authenticated && data.user ? data.user : null);
      })
      .catch(() => { if (!cancelled) setUser(null); })
      .finally(() => { if (!cancelled) setAuthLoading(false); });
    return () => { cancelled = true; };
  }, [pathname]);



  useEffect(() => {
    if (!showDropdown && !mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setShowDropdown(false); setMobileOpen(false); }
    };
    const onPointer = (e: MouseEvent) => {
      if (showDropdown && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [showDropdown, mobileOpen]);

  const handleLogout = async () => {
    try {
      const { signOutFirebase } = await import('@/lib/firebase/client');
      await signOutFirebase();
    } catch {
      // Ignore client signout error if Firebase is not configured
    }
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    invalidateClientSession();
    setUser(null);
    setShowDropdown(false);
    setMobileOpen(false);
    router.push('/');
    router.refresh();
  };

  const isActive = (href: string) => pathname === href || (href !== '/#upload' && pathname.startsWith(`${href}/`));

  return (
    <header className="sticky top-0 z-40 w-full border-b border-border bg-surface-1/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5 group ui-transition">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-white shadow-xs ui-transition group-hover:bg-accent">
            <span className="font-black text-xs tracking-tighter">SH!T</span>
          </span>
          <span className="flex flex-col">
            <span className="font-bold text-base tracking-tight leading-none text-ink">SH!T</span>
            <span className="text-[10px] font-semibold uppercase tracking-widest text-ink-muted mt-1">
              Adaptive Practice
            </span>
          </span>
        </Link>

        <nav aria-label="Main navigation" className="hidden md:flex items-center gap-1">
          {NAV_ITEMS.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              aria-current={isActive(href) ? 'page' : undefined}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium ui-transition ${
                isActive(href)
                  ? 'bg-surface-2 text-ink'
                  : 'text-ink-secondary hover:bg-surface-2 hover:text-ink'
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {authLoading ? (
            <Skeleton className="h-9 w-32 rounded-full" />
          ) : user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setShowDropdown((v) => !v)}
                aria-expanded={showDropdown}
                aria-haspopup="menu"
                aria-label="Account menu"
                className="flex items-center gap-2 rounded-full border border-border bg-surface-1 p-1.5 pr-2.5 shadow-xs ui-transition hover:border-border-bright hover:bg-surface-subtle"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-ink text-xs font-bold text-white">
                  {user.full_name ? user.full_name.charAt(0).toUpperCase() : 'U'}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate text-xs font-semibold text-ink">
                  {user.full_name}
                </span>
                {user.is_demo && (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold text-warning-ink">
                    Demo
                  </span>
                )}
                <ChevronDown className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
              </button>

              {showDropdown && (
                <div role="menu" className="absolute right-0 mt-2 w-56 rounded-xl border border-border bg-surface-1 p-1.5 shadow-elevated">
                  <div className="border-b border-border px-3 py-2.5">
                    <p className="truncate text-xs font-semibold text-ink">{user.full_name}</p>
                    <p className="mt-0.5 truncate text-[11px] text-ink-muted">{user.email}</p>
                  </div>
                  <Link role="menuitem" href="/dashboard" onClick={() => setShowDropdown(false)} className="mt-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary ui-transition hover:bg-surface-2 hover:text-ink">
                    <LayoutDashboard className="h-4 w-4" /> Dashboard
                  </Link>
                  <Link role="menuitem" href="/mastery" onClick={() => setShowDropdown(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary ui-transition hover:bg-surface-2 hover:text-ink">
                    <Brain className="h-4 w-4" /> Mastery & Weaknesses
                  </Link>
                  <Link role="menuitem" href="/history" onClick={() => setShowDropdown(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary ui-transition hover:bg-surface-2 hover:text-ink">
                    <History className="h-4 w-4" /> Interview History
                  </Link>
                  <Link role="menuitem" href="/profile" onClick={() => setShowDropdown(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink-secondary ui-transition hover:bg-surface-2 hover:text-ink">
                    <UserIcon className="h-4 w-4" /> Profile & Settings
                  </Link>
                  <div className="my-1 border-t border-border" />
                  <button role="menuitem" type="button" onClick={handleLogout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-danger ui-transition hover:bg-danger-soft">
                    <LogOut className="h-4 w-4" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-2">
              <Link href="/login" className="rounded-lg px-3.5 py-2 text-sm font-semibold text-ink-secondary ui-transition hover:text-ink hover:bg-surface-2">
                Log In
              </Link>
              <Link href="/login?tab=signup" className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white shadow-xs ui-transition hover:bg-accent">
                Get Started
              </Link>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface-1 text-ink-secondary ui-transition hover:bg-surface-2 md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav aria-label="Mobile navigation" className="border-t border-border bg-surface-1 px-4 py-3 shadow-card md:hidden">
          <div className="flex flex-col gap-1">
            {NAV_ITEMS.map(({ href, label, Icon }) => (
              <Link
                key={href}
                href={href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ui-transition ${
                  isActive(href) ? 'bg-surface-2 text-ink' : 'text-ink-secondary hover:bg-surface-2'
                }`}
              >
                <Icon className="h-4 w-4" /> {label}
              </Link>
            ))}
            <Link href="/profile" onClick={() => setMobileOpen(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink-secondary ui-transition hover:bg-surface-2">
              <UserIcon className="h-4 w-4" /> Profile & Settings
            </Link>
            {!user && (
              <div className="mt-2 flex gap-2 border-t border-border pt-3">
                <Link href="/login" onClick={() => setMobileOpen(false)} className="flex-1 rounded-lg border border-border-bright px-3 py-2 text-center text-sm font-semibold text-ink">
                  Log In
                </Link>
                <Link href="/login?tab=signup" onClick={() => setMobileOpen(false)} className="flex-1 rounded-lg bg-ink px-3 py-2 text-center text-sm font-semibold text-white">
                  Get Started
                </Link>
              </div>
            )}
            {user && (
              <button type="button" onClick={handleLogout} className="mt-2 flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-danger ui-transition hover:bg-danger-soft">
                <LogOut className="h-4 w-4" /> Sign Out
              </button>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
