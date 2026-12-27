"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, Unlink, AlertCircle, CheckCircle2, FolderGit2, Link2 } from "lucide-react";

type Repo = { id:number; owner:string; name:string; full_name:string; private:boolean; default_branch?:string; html_url?:string; description?:string|null; updated_at?:string|null };
type Snapshot = { id:string; repo:{full_name:string}; branch:string; commit_sha:string; analyzed_at:string; file_count_scanned:number; files_skipped:number; concept_count:number; evidence_count:number; summary:{languages:string[]; frameworks:string[]; testing_signals:string[]; infra_signals:string[]; readme_summary?:string} };
type Job = { id:string; repo_full_name:string; status:string; stage:string; progress:number; error?:string|null; snapshot_id?:string };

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
          const rd = await rr.json().catch(()=>({}));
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
    const t = setTimeout(() => { void refresh(); }, 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const active = jobs.find(j => j.status === 'queued' || j.status === 'running');
    if (!active) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/github/ingest/${encodeURIComponent(active.id)}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setJobs(prev => prev.map(j => j.id === active.id ? d.job : j));
      if (d.job.status === 'completed' || d.job.status === 'failed' || d.job.status === 'canceled') {
        void refresh();
      }
    }, 1500);
    return () => clearInterval(t);
  }, [jobs]);

  const connect = () => { window.location.href = '/api/github/connect?returnTo=' + encodeURIComponent('/#upload'); };
  const disconnect = async () => {
    setBusy('disconnect'); setError(null);
    try {
      const r = await fetch('/api/github/disconnect', { method: 'POST' });
      if (!r.ok) throw new Error('Disconnect failed');
      setNotice('GitHub disconnected. Tokens removed from this workspace.');
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Disconnect failed'); }
    finally { setBusy(null); }
  };
  const ingest = async (fullName: string) => {
    setBusy(fullName); setError(null); setNotice(null);
    try {
      const r = await fetch('/api/github/ingest', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ repo_full_name: fullName }) });
      const d = await r.json().catch(()=>({}));
      if (!r.ok) throw new Error(d.error || 'Failed to start ingestion');
      setNotice(`Ingestion started for ${fullName}. Scanning is bounded and read-only.`);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Failed to start ingestion'); }
    finally { setBusy(null); }
  };
  const cancel = async (jobId: string) => {
    await fetch(`/api/github/ingest/${encodeURIComponent(jobId)}`, { method:'POST' }).catch(()=>undefined);
    await refresh();
  };
  const importSnapshot = async (snapshotId: string) => {
    setBusy(snapshotId); setError(null);
    try {
      const r = await fetch('/api/github/import', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ snapshot_id: snapshotId }) });
      const d = await r.json().catch(()=>({}));
      if (!r.ok) throw new Error(d.error || 'Import failed');
      setNotice('Repository imported as a practice project. Opening dashboard...');
      router.push('/dashboard');
    } catch (e) { setError(e instanceof Error ? e.message : 'Import failed'); }
    finally { setBusy(null); }
  };

  return (
    <div className="rounded-2xl border border-neutral-200/80 bg-neutral-50/50 p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-neutral-700">3. GitHub Repository (Optional, read-only)</span>
          <p className="text-[11px] text-neutral-600">Connect GitHub, pick a repo, and we scan code/docs/config with evidence. No writes to your repos.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => void refresh()} className="text-xs px-2 py-1 rounded border border-neutral-200 bg-white hover:bg-neutral-50"><RefreshCw className="h-3.5 w-3.5" /></button>
          {connected ? (
            <button onClick={() => void disconnect()} disabled={busy==='disconnect'} className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-700 bg-white px-2.5 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50">
              {busy==='disconnect' ? <Loader2 className="h-3.5 w-3.5 animate-spin"/> : <Unlink className="h-3.5 w-3.5" />} Disconnect
            </button>
          ) : (
            <button onClick={connect} disabled={!configured} className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-neutral-900 px-2.5 py-1.5 rounded-lg hover:bg-violet-700 disabled:opacity-50">
              <Link2 className="h-3.5 w-3.5" /> Connect GitHub
            </button>
          )}
        </div>
      </div>

      {!configured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          GitHub is not configured on this deployment. Add server-side <code>GITHUB_CLIENT_ID</code>, <code>GITHUB_CLIENT_SECRET</code>, and optional <code>GITHUB_REDIRECT_URI</code>/<code>GITHUB_TOKEN_ENCRYPTION_KEY</code>. The feature stays disabled until configured.
        </div>
      )}
      {configured && !connected && (
        <div className="rounded-xl border border-neutral-200 bg-white p-3 text-xs text-neutral-600">
          Not connected. SH!T requests read-only access for repo metadata/contents you authorize. Tokens are encrypted server-side and never exposed to the browser.
        </div>
      )}
      {connected && (
        <div className="mb-3 text-xs text-emerald-700 flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5" /> Connected as <span className="font-semibold">{username}</span> (read-only)</div>
      )}
      {error && <div className="mb-3 flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700"><AlertCircle className="h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div className="mb-3 rounded-xl bg-violet-50 border border-violet-200 p-3 text-xs text-violet-800">{notice}</div>}

      {connected && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-neutral-200 bg-white p-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-2">Repositories</p>
            <div className="max-h-56 overflow-auto space-y-2">
              {loading ? <div className="text-xs text-neutral-500 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin"/>Loading...</div> : repos.length === 0 ? <div className="text-xs text-neutral-500">No repositories found (or access not granted).</div> : repos.map(r => (
                <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-neutral-100 p-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-neutral-900 truncate">{r.full_name} {r.private ? <span className="text-[10px] text-neutral-500">(private)</span> : <span className="text-[10px] text-neutral-500">(public)</span>}</p>
                    <p className="text-[10px] text-neutral-500 truncate">{r.description || 'No description'}</p>
                  </div>
                  <button onClick={() => void ingest(r.full_name)} disabled={busy===r.full_name} className="shrink-0 text-[11px] font-semibold px-2 py-1 rounded bg-violet-50 text-violet-700 border border-violet-100 hover:bg-violet-100 disabled:opacity-50">
                    {busy===r.full_name ? 'Starting...' : 'Analyze'}
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-600 mb-2">Analysis jobs / snapshots</p>
            <div className="max-h-56 overflow-auto space-y-2">
              {jobs.slice(0,5).map(j => (
                <div key={j.id} className="rounded-lg border border-neutral-100 p-2 text-xs">
                  <div className="flex items-center justify-between gap-2"><span className="font-semibold truncate">{j.repo_full_name}</span><span className="text-[10px] uppercase text-neutral-500">{j.status}</span></div>
                  <div className="mt-1 text-[11px] text-neutral-600">{j.stage}</div>
                  <div className="mt-1 h-1.5 bg-neutral-100 rounded-full overflow-hidden"><div className="h-full bg-violet-600" style={{width: `${j.progress}%`}} /></div>
                  {(j.status==='queued'||j.status==='running') && <button onClick={() => void cancel(j.id)} className="mt-1 text-[10px] text-neutral-500 underline">Cancel</button>}
                  {j.error && <div className="mt-1 text-[10px] text-rose-600">{j.error}</div>}
                </div>
              ))}
              {snapshots.length === 0 ? <div className="text-xs text-neutral-500">No analyzed repositories yet.</div> : snapshots.map(s => (
                <div key={s.id} className="rounded-lg border border-neutral-100 p-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-neutral-900 truncate flex items-center gap-1"><FolderGit2 className="h-3.5 w-3.5" />{s.repo.full_name}</p>
                      <p className="text-[10px] text-neutral-500 truncate">{s.branch} @ {s.commit_sha.slice(0,7)} ? {s.file_count_scanned} files ? {s.evidence_count} evidence items</p>
                      <p className="text-[10px] text-neutral-500 truncate">{[...s.summary.languages, ...s.summary.frameworks].slice(0,5).join(', ') || 'No frameworks detected'}</p>
                    </div>
                    <button onClick={() => void importSnapshot(s.id)} disabled={busy===s.id} className="shrink-0 text-[11px] font-semibold px-2 py-1 rounded bg-neutral-900 text-white hover:bg-violet-700 disabled:opacity-50">{busy===s.id ? 'Importing...' : 'Use for practice'}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
