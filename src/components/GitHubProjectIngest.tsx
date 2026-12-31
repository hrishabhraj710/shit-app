'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw, Unlink, AlertCircle, CheckCircle2, FolderGit2, Link2 } from 'lucide-react';
import { Alert, Badge, Button, ProgressBar, Skeleton } from '@/components/ui';

type Repo = {
  id: number; owner: string; name: string; full_name: string;
  private: boolean; default_branch?: string; html_url?: string;
  description?: string | null; updated_at?: string | null;
};
type Snapshot = {
  id: string; repo: { full_name: string }; branch: string; commit_sha: string;
  analyzed_at: string; file_count_scanned: number; files_skipped: number;
  concept_count: number; evidence_count: number;
  summary: { languages: string[]; frameworks: string[]; testing_signals: string[]; infra_signals: string[]; readme_summary?: string };
};
type Job = { id: string; repo_full_name: string; status: string; stage: string; progress: number; error?: string | null; snapshot_id?: string };

function friendlyOAuthError(code: string): string {
  switch (code) {
    case 'access_denied':
      return 'GitHub authorization was cancelled or denied. No connection was created.';
    case 'not_configured':
      return 'GitHub OAuth is not configured on this deployment.';
    case 'unauthorized':
      return 'Please sign in to SH!T before connecting GitHub.';
    case 'Invalid OAuth state.':
    case 'Invalid OAuth state signature.':
      return 'GitHub OAuth state check failed (possible expired or mismatched session). Please try Connect GitHub again.';
    case 'OAuth state expired.':
      return 'GitHub sign-in took too long and the OAuth state expired. Please try Connect GitHub again.';
    default:
      return `GitHub connection failed: ${code}`;
  }
}

export default function GitHubProjectIngest() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [connected, setConnected] = useState(false);
  const [username, setUsername] = useState<string | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/github/status', { cache: 'no-store' });
      if (res.status === 401) { setConnected(false); setConfigured(false); return; }
      const data = await res.json();
      setConfigured(Boolean(data.configured));
      setConnected(Boolean(data.connection?.connected));
      setUsername(data.connection?.username || null);
      setSnapshots(data.snapshots || []);
      setJobs(data.jobs || []);
      if (data.connection?.connected) {
        const rr = await fetch('/api/github/repos?per_page=50', { cache: 'no-store' });
        if (rr.ok) {
          const rd = await rr.json();
          setRepos(rd.repos || []);
        } else {
          const rd = await rr.json().catch(() => ({}));
          if (rr.status === 401) { setConnected(false); setError(rd.error || 'GitHub connection expired. Please reconnect.'); }
        }
      } else {
        setRepos([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load GitHub status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    // Surface OAuth callback result params once, then strip them from the address bar.
    let oauthNotice: string | null = null;
    let oauthError: string | null = null;
    try {
      const params = new URLSearchParams(window.location.search);
      const gh = params.get('github');
      const ghErr = params.get('github_error');
      if (gh === 'connected') oauthNotice = 'GitHub connected. Public repositories are listed below.';
      if (ghErr) oauthError = friendlyOAuthError(ghErr);
      if (gh || ghErr) {
        params.delete('github');
        params.delete('github_error');
        const qs = params.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
      }
    } catch { /* ignore URL parsing errors */ }

    fetch('/api/github/status', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) return { unauthorized: true as const };
        const data = await res.json();
        return { unauthorized: false as const, data };
      })
      .then(async (result) => {
        if (cancelled) return;
        if (oauthError) setError(oauthError);
        if (oauthNotice) setNotice(oauthNotice);
        if (result.unauthorized) { setConnected(false); setConfigured(false); return; }
        const data = result.data;
        setConfigured(Boolean(data.configured));
        setConnected(Boolean(data.connection?.connected));
        setUsername(data.connection?.username || null);
        setSnapshots(data.snapshots || []);
        setJobs(data.jobs || []);
        if (data.connection?.connected) {
          const rr = await fetch('/api/github/repos?per_page=50', { cache: 'no-store' });
          if (cancelled) return;
          if (rr.ok) {
            const rd = await rr.json();
            if (!cancelled) setRepos(rd.repos || []);
          } else {
            const rd = await rr.json().catch(() => ({}));
            if (!cancelled && rr.status === 401) { setConnected(false); setError(rd.error || 'GitHub connection expired. Please reconnect.'); }
          }
        } else {
          setRepos([]);
        }
      })
      .catch((e: unknown) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load GitHub status'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const active = jobs.find((j) => j.status === 'queued' || j.status === 'running');
    if (!active) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/github/ingest/${encodeURIComponent(active.id)}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setJobs((prev) => prev.map((j) => (j.id === active.id ? d.job : j)));
      if (['completed', 'failed', 'canceled'].includes(d.job.status)) void refresh();
    }, 1500);
    return () => clearInterval(t);
  }, [jobs]);

  const disconnect = async () => {
    setBusy('disconnect'); setError(null);
    try {
      const r = await fetch('/api/github/disconnect', { method: 'POST' });
      if (!r.ok) throw new Error('Disconnect failed');
      setNotice('GitHub disconnected. Access token revoked at GitHub and removed from this workspace.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Disconnect failed'); }
    finally { setBusy(null); }
  };
  const ingest = async (fullName: string) => {
    setBusy(fullName); setError(null); setNotice(null);
    try {
      const r = await fetch('/api/github/ingest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repo_full_name: fullName }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Failed to start ingestion');
      setNotice(`Ingestion started for ${fullName}. Public repository scanning is bounded (GET requests only).`);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to start ingestion'); }
    finally { setBusy(null); }
  };
  const cancel = async (jobId: string) => {
    await fetch(`/api/github/ingest/${encodeURIComponent(jobId)}`, { method: 'POST' }).catch(() => undefined);
    await refresh();
  };
  const importSnapshot = async (snapshotId: string) => {
    setBusy(snapshotId); setError(null);
    try {
      const r = await fetch('/api/github/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshot_id: snapshotId }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Import failed');
      setNotice('Opening Project Intelligence…');
      router.push(`/projects/${encodeURIComponent(d.projectId)}`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Import failed'); }
    finally { setBusy(null); }
  };

  return (
    <section className="rounded-2xl border border-border bg-surface-subtle p-4 sm:p-5" aria-label="GitHub repository ingestion">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
              3. GitHub Repository (Optional)
            </span>
            <Badge tone={connected ? 'success' : configured ? 'warning' : 'neutral'}>
              {connected ? `Connected as ${username || 'GitHub'}` : configured ? 'Not connected' : 'Not configured'}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Connect GitHub, pick a public repository, and extract bounded code evidence. SH!T only sends GET requests to GitHub and never modifies your repos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => void refresh()} disabled={loading} aria-label="Refresh GitHub status">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          {connected ? (
            <Button type="button" variant="outline" size="sm" disabled={busy === 'disconnect'} onClick={() => void disconnect()}>
              {busy === 'disconnect' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlink className="h-3.5 w-3.5" />} Disconnect
            </Button>
          ) : configured ? (
            <a
              href={'/api/github/connect?returnTo=' + encodeURIComponent('/#upload')}
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-ink bg-ink px-3 text-xs font-semibold text-white shadow-sm ui-transition hover:bg-[#232a33]"
            >
              <Link2 className="h-3.5 w-3.5" /> Connect GitHub
            </a>
          ) : (
            <Button type="button" size="sm" disabled>
              <Link2 className="h-3.5 w-3.5" /> Connect GitHub
            </Button>
          )}
        </div>
      </div>

      {loading && <div className="mt-4"><Skeleton className="h-16 rounded-xl" /></div>}

      {!loading && !configured && (
        <Alert tone="warning" className="mt-4" title="GitHub integration is not configured on this deployment">
          Add server-side <code>GITHUB_CLIENT_ID</code> and <code>GITHUB_CLIENT_SECRET</code> to enable public repository analysis. Resume practice works without it.
        </Alert>
      )}
      {!loading && configured && !connected && (
        <div className="mt-4 rounded-xl border border-border bg-surface-1 p-3 text-xs text-ink-muted">
          Not connected. OAuth requests only <code>read:user</code> (profile read) — <strong>not</strong> <code>repo</code> or <code>public_repo</code> (which would grant repository write access). Classic OAuth with <code>read:user</code> supports <strong>public repositories only</strong>; private repos are not accessed (private read-only requires a GitHub App with Contents: Read). Tokens are AES-256-GCM encrypted on the server and never returned to the browser.
        </div>
      )}
      {!loading && connected && (
        <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-success-ink">
          <CheckCircle2 className="h-3.5 w-3.5" /> Connected{username ? ` as ${username}` : ''} — public repositories only; SH!T sends GET requests only to GitHub.
        </p>
      )}
      {error && <Alert tone="danger" className="mt-4">{error}</Alert>}
      {notice && <Alert tone="info" className="mt-4">{notice}</Alert>}

      {connected && !loading && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-1 p-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-muted">Public repositories</p>
            <div className="max-h-56 space-y-2 overflow-auto">
              {repos.length === 0 ? (
                <p className="text-xs text-ink-muted">No public repositories found (or access not granted).</p>
              ) : repos.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">{r.full_name} <span className="font-normal text-ink-muted">({r.private ? 'private' : 'public'})</span></p>
                    <p className="truncate text-[10px] text-ink-muted">{r.description || 'No description'}</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" disabled={busy === r.full_name} onClick={() => void ingest(r.full_name)} className="shrink-0">
                    {busy === r.full_name ? 'Starting…' : 'Analyze Repository'}
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-1 p-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-muted">Analysis jobs &amp; snapshots</p>
            <div className="max-h-56 space-y-2 overflow-auto">
              {jobs.length === 0 && snapshots.length === 0 && (
                <p className="text-xs text-ink-muted">No analyzed repositories yet.</p>
              )}
              {jobs.slice(0, 5).map((j) => (
                <div key={j.id} className="rounded-lg border border-border p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-ink">{j.repo_full_name}</span>
                    <Badge tone={j.status === 'failed' ? 'danger' : ['completed'].includes(j.status) ? 'success' : 'info'}>{j.status}</Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-muted">{j.stage}</p>
                  <ProgressBar value={j.progress} label={`${j.repo_full_name} analysis progress`} className="mt-1.5" />
                  {(j.status === 'queued' || j.status === 'running') && (
                    <button type="button" onClick={() => void cancel(j.id)} className="mt-1 text-[10px] font-medium text-ink-muted underline hover:text-ink">Cancel</button>
                  )}
                  {j.error && <p className="mt-1 flex items-center gap-1 text-[10px] text-danger"><AlertCircle className="h-3 w-3" /> {j.error}</p>}
                </div>
              ))}
              {snapshots.map((s) => (
                <div key={s.id} className="rounded-lg border border-border p-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-semibold text-ink">
                        <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-ink-muted" /> {s.repo.full_name}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-ink-muted">
                        {s.branch} @ {s.commit_sha.slice(0, 7)} · {s.file_count_scanned} files · {s.evidence_count} evidence items
                      </p>
                      <p className="truncate text-[10px] text-ink-muted">
                        {[...s.summary.languages, ...s.summary.frameworks].slice(0, 5).join(', ') || 'No frameworks detected'}
                      </p>
                    </div>
                    <Button type="button" size="sm" disabled={busy === s.id} onClick={() => void importSnapshot(s.id)} className="shrink-0">
                      {busy === s.id ? 'Importing…' : 'Open Project Intelligence'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
