/**
 * Integration Status API - server-side only.
 * Returns connectivity metadata. NEVER returns API keys or secrets.
 */

import { NextResponse } from 'next/server';
import { probeOpenRouterConnection, getConfiguredModel, isOpenRouterConfigured, isAIFeatureAvailable } from '@/lib/ai/openrouter';
import { getRouterConfig, isModelAllowed } from '@/lib/ai/model-config';
import { summarizeAIRequestLogs } from '@/lib/ai/observability';
import { isFirebaseConfigured } from '@/lib/firebase/client';
import { isFirebaseAdminConfigured, getAdminFirestore } from '@/lib/firebase/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function probeFirebase(): Promise<{
  configured: boolean;
  connected: boolean;
  projectId?: string;
  latencyMs: number;
  error?: string;
  mode: 'admin_firestore' | 'identity_toolkit' | 'unconfigured';
}> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const configured = isFirebaseConfigured();
  if (!configured || !projectId) {
    return {
      configured: false,
      connected: false,
      latencyMs: 0,
      error: 'Firebase web config is not configured',
      mode: 'unconfigured',
    };
  }

  const start = Date.now();
  try {
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      const adminDb = await getAdminFirestore();
      if (adminDb) {
        await adminDb.collection('users').limit(1).get();
        return {
          configured: true,
          connected: true,
          projectId,
          latencyMs: Date.now() - start,
          mode: 'admin_firestore',
        };
      }
    }

    // Probe the Identity Toolkit endpoint using the public API key (works on Spark plan).
    const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    const probe = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(apiKey || '')}`,
      { method: 'GET', signal: AbortSignal.timeout(6000) }
    );
    const latencyMs = Date.now() - start;
    // 400/401/403/404 all still prove the endpoint is reachable and the project config is present.
    if (probe.status >= 200 && probe.status < 500) {
      return {
        configured: true,
        connected: true,
        projectId,
        latencyMs,
        mode: 'identity_toolkit',
      };
    }
    return {
      configured: true,
      connected: false,
      projectId,
      latencyMs,
      error: `Firebase probe responded with HTTP ${probe.status}`,
      mode: 'identity_toolkit',
    };
  } catch (err: unknown) {
    return {
      configured: true,
      connected: false,
      projectId,
      latencyMs: Date.now() - start,
      error: !process.env.VERCEL && err instanceof Error ? err.message : 'Authentication service unavailable',
      mode: 'identity_toolkit',
    };
  }
}

export async function GET() {
  const config = getRouterConfig();
  const [openrouterResult, firebaseResult, aiLogs] = await Promise.all([
    probeOpenRouterConnection(),
    probeFirebase(),
    summarizeAIRequestLogs().catch(() => null),
  ]);
  const routeConfig = Object.fromEntries(Object.entries(config.routes).map(([task, r]) => [task, {
    primary: { provider: r.primary.provider, model: r.primary.model, pricing: isModelAllowed(r.primary).pricing },
    fallbacks: r.fallbacks.map((f) => ({ provider: f.provider, model: f.model, pricing: isModelAllowed(f).pricing })),
    timeoutMs: r.timeoutMs,
    maxRetries: r.maxRetries,
    qualityTier: r.qualityTier,
  }]));

  const durableStore = Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL && process.env.BLOB_STORE_ID));
  const authMode = firebaseResult.configured ? 'firebase_or_demo_session' : 'demo_session';

  return NextResponse.json(
    {
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'unknown',
      integrations: {
        openrouter: {
          configured: isOpenRouterConfigured(),
          connected: openrouterResult.connected,
          model: getConfiguredModel(),
          latencyMs: openrouterResult.latencyMs,
          ...(openrouterResult.error ? { error: openrouterResult.error } : {}),
          keyPresent: Boolean(process.env.OPENROUTER_API_KEY?.length),
          zeroCostMode: {
            freeOnly: config.freeOnly,
            paidModelsAllowed: config.allowPaidModels,
            defaultProvider: config.defaultProvider,
          },
          routing: routeConfig,
        },
        providers: {
          activeProvider: config.defaultProvider,
          activeModel: getConfiguredModel(),
          availability: config.providerAvailability,
        },
        firebase: {
          configured: firebaseResult.configured,
          connected: firebaseResult.connected,
          ...(firebaseResult.projectId ? { projectId: firebaseResult.projectId } : {}),
          latencyMs: firebaseResult.latencyMs,
          ...(firebaseResult.error ? { error: firebaseResult.error } : {}),
          adminConfigured: isFirebaseAdminConfigured(),
          mode: firebaseResult.mode,
        },
        github: {
          configured: Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET),
          connected: false,
          mode: process.env.GITHUB_APP_SLUG ? 'oauth_plus_app_install' : 'oauth_read_user',
          message: !process.env.GITHUB_CLIENT_ID || !process.env.GITHUB_CLIENT_SECRET
            ? 'GitHub OAuth is not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.'
            : 'GitHub OAuth configured. Users must connect explicitly; tokens are server-side only.',
        },
        blob: {
          configured: durableStore,
          connected: durableStore,
          mode: durableStore ? 'vercel_blob' : 'local_file_fallback',
        },
      },
      fallbackMode: {
        projectGenerationConfigured: isAIFeatureAvailable(true),
        active: !openrouterResult.connected || !firebaseResult.connected || !durableStore,
        aiInference: openrouterResult.connected ? 'live_llm_free_tier' : 'deterministic_fallback',
        database: durableStore ? 'vercel_blob_workspace_store' : 'local_workspace_store',
        auth: authMode,
      },
      observability: aiLogs,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
        'X-Powered-By': 'SH!T Platform',
      },
    }
  );
}
