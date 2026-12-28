'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Check, Flame, LogOut, ShieldCheck, Trash2, TrendingUp, User as UserIcon } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { Alert, Button, Card, CardHeader, Input, Modal, PageHeader, Skeleton, StatTile } from '@/components/ui';
import { fetchSessionUser, invalidateClientSession } from '@/lib/client-session';
import type { DashboardMetrics } from '@/types';

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<{ id: string; email: string; full_name: string } | null>(null);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchSessionUser(),
      fetch('/api/analytics', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([me, analytics]) => {
        if (!active) return;
        if (me.authenticated && me.user) {
          setUser(me.user);
          setName(me.user.full_name);
        }
        if (analytics) setMetrics(analytics);
      })
      .catch(() => { if (active) setLoadError('Could not load your profile. Please reload.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    if (!name.trim()) {
      setActionError('Display name is required.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: name.trim() }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not save profile');
      }
      const data = (await res.json()) as { profile?: { full_name?: string } };
      if (data.profile?.full_name) setUser((prev) => (prev ? { ...prev, full_name: data.profile!.full_name! } : prev));
      invalidateClientSession();
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not save profile');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    invalidateClientSession();
    router.push('/');
    router.refresh();
  };

  const handleDeleteAccount = async () => {
    setIsDeleting(true);
    setActionError('');
    try {
      const res = await fetch('/api/profile', { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not delete account');
      }
      invalidateClientSession();
      router.push('/');
      router.refresh();
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not delete account');
      setIsDeleting(false);
      setShowDeleteConfirm(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-6">
        <PageHeader backHref="/dashboard" title="Profile & Settings" description="Your account details and persisted practice statistics." />

        {loading ? (
          <div className="space-y-6" role="status" aria-label="Loading profile">
            <Skeleton className="h-44 rounded-2xl" />
            <div className="grid gap-6 md:grid-cols-2"><Skeleton className="h-64 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>
          </div>
        ) : (
          <>
            {loadError && <Alert tone="warning" title="Some details could not be loaded">{loadError}</Alert>}
            {actionError && <Alert tone="danger" title="Action failed">{actionError}</Alert>}

            <Card className="shadow-elevated">
              <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-ink text-2xl font-bold text-white shadow-sm">
                  {name ? name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-ink">{name || 'Developer Profile'}</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">{user?.email || 'user@example.com'}</p>
                  <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatTile label="SH!Ts Done" value={metrics?.total_questions_answered ?? 0} icon={TrendingUp} tone="accent" />
                    <StatTile label="Accuracy" value={`${metrics?.overall_accuracy ?? 0}%`} icon={Check} tone="success" />
                    <StatTile label="Current Streak" value={`${metrics?.current_streak ?? 0}d`} icon={Flame} tone="warning" />
                    <StatTile label="Highest Level" value={`L${metrics?.highest_difficulty_unlocked ?? 1}`} icon={Award} tone="info" />
                  </div>
                </div>
              </div>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader title="Edit Profile" subtitle="Update how your name appears in your workspace." icon={UserIcon} />
                <form onSubmit={handleUpdateProfile} className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="profile-name" className="mb-1.5 block text-xs font-semibold text-ink-secondary">Display Name</label>
                    <Input id="profile-name" type="text" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="profile-email" className="mb-1.5 block text-xs font-semibold text-ink-secondary">Email</label>
                    <Input id="profile-email" type="email" disabled value={user?.email || ''} />
                  </div>
                  <Button type="submit" loading={isSaving}>
                    {!isSaving && <>{savedSuccess && <Check className="h-3.5 w-3.5" />} {savedSuccess ? 'Saved Changes' : 'Save Profile'}</>}
                  </Button>
                </form>
              </Card>

              <Card className="flex flex-col justify-between">
                <div>
                  <CardHeader title="Account & Session" subtitle="Manage your active browser session." icon={ShieldCheck} />
                  <div className="mt-5">
                    <Button variant="outline" onClick={() => void handleLogout()}><LogOut className="h-4 w-4" /> Sign Out</Button>
                  </div>
                </div>
                <div className="mt-8 border-t border-border pt-5">
                  <p className="text-xs font-bold text-danger">Danger Zone</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                    Permanently delete your account, uploaded resumes, and learning history.
                  </p>
                  <Button variant="danger" size="sm" className="mt-3" onClick={() => setShowDeleteConfirm(true)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete Account
                  </Button>
                </div>
              </Card>
            </div>
          </>
        )}
      </main>

      <Modal
        open={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        title="Confirm Deletion"
        description="Are you sure you want to delete your account? All your uploaded resumes, extracted projects, and adaptive practice sessions will be permanently purged."
        footer={
          <>
            <Button variant="outline" disabled={isDeleting} onClick={() => setShowDeleteConfirm(false)}>Cancel</Button>
            <Button variant="danger" loading={isDeleting} onClick={() => void handleDeleteAccount()}>
              {!isDeleting && 'Confirm Delete'}
            </Button>
          </>
        }
      />
    </div>
  );
}
