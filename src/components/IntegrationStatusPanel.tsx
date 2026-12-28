'use client';

import { useState, useSyncExternalStore } from 'react';
import {
  Server,
  Database,
  Zap,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Activity,
  Loader2,
} from 'lucide-react';

interface OpenRouterStatus {
  configured: boolean;
  connected: boolean;
  model?: string;
  latencyMs: number;
  error?: string;
  keyPresent: boolean;
  routing?: Record<string, unknown>;
}

interface FirebaseStatus {
  configured: boolean;
  connected: boolean;
  projectId?: string;
  latencyMs: number;
  error?: string;
  adminConfigured?: boolean;
  mode?: string;
}

interface IntegrationStatus {
  timestamp: string;
  environment: string;
  integrations: {
    openrouter: OpenRouterStatus;
    firebase: FirebaseStatus;
    blob?: { configured: boolean; connected: boolean; mode?: string };
  };
  fallbackMode: {
    active: boolean;
    aiInference: string;
    database: string;
    auth: string;
  };
  observability?: unknown;
}

function StatusDot({ ok, loading }: { ok?: boolean; loading?: boolean }) {
  if (loading) return <Loader2 className="h-3 w-3 animate-spin text-neutral-400" />;
  if (ok === true) return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />;
  if (ok === false) return <XCircle className="h-3.5 w-3.5 text-red-500" />;
  return <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />;
}

export default function IntegrationStatusPanel() {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  // Read browser hostname via useSyncExternalStore: server snapshot is false so
  // hydration matches, then the client renders the local-only status widget.
  const isVisible = useSyncExternalStore(
    () => () => {},
    () =>
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.includes('local'),
    () => false,
  );

  const refreshStatus = async () => {
    if (isLoading) return;
    setIsLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/integration-status', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Status probe failed (${res.status})`);
      const data = (await res.json()) as IntegrationStatus;
      setStatus(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not probe integrations.');
    } finally {
      setIsLoading(false);
    }
  };

  const openPanel = async () => {
    const next = !isExpanded;
    setIsExpanded(next);
    if (next && !status) await refreshStatus();
  };

  if (!isVisible) return null;

  const or = status?.integrations.openrouter;
  const fb = status?.integrations.firebase;
  const blob = status?.integrations.blob;

  return (
    <div className="fixed bottom-4 right-4 z-50 max-w-xs">
      <button
        type="button"
        onClick={() => { void openPanel(); }}
        aria-expanded={isExpanded}
        aria-controls="integration-status-panel"
        className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-bold shadow-sm border backdrop-blur-md ui-transition ${
          status?.fallbackMode.active === false
            ? 'bg-emerald-50/90 border-emerald-200 text-emerald-800'
            : status
              ? 'bg-amber-50/90 border-amber-200 text-amber-800'
              : 'bg-neutral-50/90 border-neutral-200 text-neutral-700'
        }`}
      >
        <Activity className="h-3 w-3" />
        <span>Integration Status</span>
        {isExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
      </button>

      {isExpanded && (
        <div id="integration-status-panel" role="region" aria-label="Runtime integrations" className="mt-2 rounded-2xl border border-border bg-white/95 p-4 shadow-elevated backdrop-blur-md">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-semibold text-ink">Runtime Integrations</h3>
            <button
              type="button"
              onClick={() => { void refreshStatus(); }}
              disabled={isLoading}
              className="rounded-lg p-1 text-ink-muted ui-transition hover:bg-surface-2 hover:text-ink disabled:opacity-50"
              title="Re-probe connections"
              aria-label="Re-probe connections"
            >
              {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </button>
          </div>

          {loadError && (
            <p role="status" className="mb-3 rounded-lg border border-amber-200 bg-warning-soft px-2.5 py-2 text-[10px] text-warning-ink">
              {loadError} <button type="button" className="font-semibold underline" onClick={() => { void refreshStatus(); }}>Retry</button>
            </p>
          )}

          {!status && !isLoading && !loadError && <p className="text-[10px] text-ink-muted">Click refresh to probe integrations.</p>}

          {status && (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="mt-0.5"><StatusDot ok={or?.connected} loading={isLoading} /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Zap className="h-3 w-3 text-violet-600" />
                    <span className="text-[11px] font-semibold text-neutral-800">OpenRouter (LLM)</span>
                  </div>
                  <p className="text-[10px] text-neutral-500 mt-0.5">
                    {or?.connected ? `Connected · ${or.model || 'model'} · ${or.latencyMs}ms` : or?.configured ? `Configured but unreachable${or.error ? `: ${or.error}` : ''}` : 'Not configured — using deterministic fallback'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5"><StatusDot ok={fb?.connected} loading={isLoading} /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Database className="h-3 w-3 text-blue-600" />
                    <span className="text-[11px] font-semibold text-neutral-800">Firebase Auth</span>
                  </div>
                  <p className="text-[10px] text-neutral-500 mt-0.5">
                    {fb?.connected ? `Connected · ${fb.projectId || 'project'} · ${fb.latencyMs}ms` : fb?.configured ? `Configured but unreachable${fb.error ? `: ${fb.error}` : ''}` : 'Not configured — demo auth mode'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="mt-0.5"><StatusDot ok={blob?.connected} loading={isLoading} /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Server className="h-3 w-3 text-emerald-600" />
                    <span className="text-[11px] font-semibold text-neutral-800">Workspace Store</span>
                  </div>
                  <p className="text-[10px] text-neutral-500 mt-0.5">
                    {blob?.connected ? `Connected · ${blob.mode || 'blob'}` : 'Local file fallback (dev)'}
                  </p>
                </div>
              </div>

              <div className="mt-2 rounded-lg bg-surface-2 border border-border px-2.5 py-2">
                <p className="text-[9px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">Active Mode</p>
                <p className="text-[10px] text-neutral-700">
                  AI: <span className="font-semibold">{status.fallbackMode.aiInference === 'live_llm' ? 'Live LLM' : 'Deterministic fallback'}</span>
                  {' · '}
                  DB: <span className="font-semibold">{status.fallbackMode.database === 'vercel_blob_workspace_store' ? 'Blob store' : 'Local store'}</span>
                </p>
              </div>

              <p className="text-[9px] text-neutral-400 text-right">Probed {new Date(status.timestamp).toLocaleTimeString()}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
