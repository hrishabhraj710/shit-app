'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Lock, Mail, Sparkles, User } from 'lucide-react';
import Navbar from '@/components/Navbar';
import { Alert, Button, Card, Input, Skeleton } from '@/components/ui';
import { getAuthErrorMessage, logAuthDiagnostic } from '@/lib/firebase/auth-errors';
import { invalidateClientSession } from '@/lib/client-session';

function isFirebaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      !process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID.includes('your-firebase-project')
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
    </svg>
  );
}

function safeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/login')) {
    return '/dashboard';
  }
  return raw;
}

function Field({
  id, label, Icon: Icon, ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; Icon: typeof Mail }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-ink-secondary">{label}</label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-ink-muted" aria-hidden="true" />
        <Input id={id} className="pl-10" {...props} />
      </div>
    </div>
  );
}

function AuthContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams.get('next'));
  const tabParam = searchParams.get('tab') === 'signup' ? 'signup' : 'login';
  const [tabOverride, setTabOverride] = useState<'login' | 'signup' | null>(null);
  const activeTab = tabOverride ?? tabParam;
  const setActiveTab = (tab: 'login' | 'signup') => {
    setTabOverride(tab);
    router.replace(`/login?tab=${tab}&next=${encodeURIComponent(nextPath)}`, { scroll: false });
  };
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);



  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setErrorMessage(null);
    try {
      if (!isFirebaseConfigured()) {
        throw new Error('Firebase is not configured in environment variables. Use email sign-in or the demo account.');
      }
      // Load Firebase SDK on demand so it stays out of the initial bundle.
      const { signInWithGoogle } = await import('@/lib/firebase/client');
      const result = await signInWithGoogle();
      if (!result) return;

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'google', idToken: result.idToken }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
        setErrorMessage(getAuthErrorMessage(data.code || data.error, 'google'));
        return;
      }
      invalidateClientSession();
      router.push(nextPath);
      router.refresh();
    } catch (err: unknown) {
      logAuthDiagnostic(err, 'google');
      setErrorMessage(getAuthErrorMessage(err, 'google'));
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMessage(null);

    const endpoint = activeTab === 'signup' ? '/api/auth/signup' : '/api/auth/login';
    const payload = activeTab === 'signup'
      ? { mode: 'credentials' as const, email, password, name: fullName }
      : { mode: 'credentials' as const, email, password };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
      if (!res.ok) {
        setErrorMessage(getAuthErrorMessage(data.code || data.error, activeTab === 'signup' ? 'signup' : 'login'));
        setIsLoading(false);
        return;
      }
      invalidateClientSession();
      router.push(nextPath);
      router.refresh();
    } catch (err: unknown) {
      setErrorMessage(getAuthErrorMessage(err, activeTab === 'signup' ? 'signup' : 'login'));
      setIsLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'demo' }),
      });
      if (!res.ok) throw new Error('Failed to start demo session');
      invalidateClientSession();
      router.push(nextPath);
      router.refresh();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Demo access error');
      setIsLoading(false);
    }
  };

  const busy = isLoading || isGoogleLoading;

  return (
    <Card className="w-full max-w-md p-7 sm:p-8 shadow-elevated">
      <div className="text-center mb-6">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-sm font-black text-white">
          SH!T
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-ink">
          {activeTab === 'login' ? 'Welcome Back' : 'Create Your Account'}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          {activeTab === 'login'
            ? 'Sign in to access your projects and adaptive practice history.'
            : 'Turn your resume into grounded, adaptive interview practice.'}
        </p>
      </div>

      {errorMessage && (
        <Alert tone="danger" title="Authentication failed" className="mb-5">{errorMessage}</Alert>
      )}

      <Button
        variant="outline"
        size="lg"
        onClick={handleGoogleSignIn}
        disabled={busy}
        loading={isGoogleLoading}
        className="w-full"
      >
        <GoogleIcon /> Continue with Google
      </Button>

      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
        <div className="relative flex justify-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          <span className="bg-surface-1 px-3">Or with email</span>
        </div>
      </div>

      <div role="tablist" aria-label="Authentication mode" className="mb-5 flex rounded-xl bg-surface-2 p-1">
        {(['login', 'signup'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => { setActiveTab(tab); setErrorMessage(null); }}
            className={`w-1/2 rounded-lg py-2 text-sm font-semibold ui-transition ${
              activeTab === tab ? 'bg-surface-1 text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {tab === 'login' ? 'Sign In' : 'Sign Up'}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {activeTab === 'signup' && (
          <Field id="full-name" label="Full Name" Icon={User} type="text" required
            value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex Mercer" autoComplete="name" />
        )}
        <Field id="email" label="Email Address" Icon={Mail} type="email" required
          value={email} onChange={(e) => setEmail(e.target.value)} placeholder="alex@example.com" autoComplete="email" />
        <Field id="password" label="Password" Icon={Lock} type="password" required
          value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••"
          autoComplete={activeTab === 'signup' ? 'new-password' : 'current-password'} />

        <Button type="submit" size="lg" disabled={busy} loading={isLoading} className="w-full">
          {!isLoading && <>{activeTab === 'login' ? 'Sign In' : 'Create Account'} <ArrowRight className="h-4 w-4" /></>}
        </Button>
      </form>

      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
        <div className="relative flex justify-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          <span className="bg-surface-1 px-3">Or instant evaluation</span>
        </div>
      </div>

      <Button variant="outline" onClick={handleDemoLogin} disabled={busy} className="w-full border-indigo-200 bg-accent-soft/60 text-accent-ink hover:bg-accent-soft">
        <Sparkles className="h-4 w-4 text-accent" /> One-Click Demo Developer Account
      </Button>
    </Card>
  );
}

export default function AuthPage() {
  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Navbar />
      <div className="flex flex-1 items-center justify-center px-4 py-12">
        <Suspense fallback={<div className="w-full max-w-md"><Skeleton className="h-[560px] rounded-2xl" /></div>}>
          <AuthContent />
        </Suspense>
      </div>
    </div>
  );
}
