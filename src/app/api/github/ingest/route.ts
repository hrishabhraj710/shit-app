import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUser } from '@/lib/auth';
import { DataRepository } from '@/lib/db';
import { getDecryptedGitHubToken } from '@/lib/github/server';
import { fetchRepoMeta, fetchRepoCommitSha } from '@/lib/github/api';
import { scanGitHubRepo } from '@/lib/github/scanner';

export const runtime = 'nodejs';
export const maxDuration = 60;

const bodySchema = z.object({ repo_full_name: z.string().min(3).max(200) });

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  const repoFullName = parsed.data.repo_full_name.trim();
  const [owner, repoName] = repoFullName.split('/');
  if (!owner || !repoName) return NextResponse.json({ error: 'Invalid repo_full_name' }, { status: 400 });

  const token = await getDecryptedGitHubToken(user.id);
  if (!token) return NextResponse.json({ error: 'GitHub not connected' }, { status: 400 });

  const job = await DataRepository.createGitHubIngestionJob(user.id, repoFullName);
  try {
    await DataRepository.updateGitHubIngestionJob(user.id, job.id, { status: 'running', stage: 'Fetching repository metadata…', progress: 5, started_at: new Date().toISOString() });
    const meta = await fetchRepoMeta(token, owner, repoName);
    if (meta.private) {
      const msg = 'Private repositories are not ingested via classic OAuth (requires repo write scope). Only public repositories are supported with read:user.';
      await DataRepository.updateGitHubIngestionJob(user.id, job.id, { status: 'failed', stage: 'Private repository skipped', error: msg, completed_at: new Date().toISOString() });
      return NextResponse.json({ error: msg }, { status: 403 });
    }
    const branch = meta.default_branch || 'main';
    await DataRepository.updateGitHubIngestionJob(user.id, job.id, { stage: `Resolving default branch (${branch})…`, progress: 8 });

    const commitSha = await fetchRepoCommitSha(token, owner, repoName, branch);
    const snapshot = await scanGitHubRepo({
      token,
      repo: {
        id: meta.id,
        owner: meta.owner.login,
        name: meta.name,
        full_name: meta.full_name,
        private: meta.private,
        default_branch: branch,
        html_url: meta.html_url,
        description: meta.description ?? null,
        updated_at: meta.updated_at ?? null,
        pushed_at: meta.pushed_at ?? null,
      },
      branch,
      commitSha,
      onProgress: async (stage, progress) => {
        await DataRepository.updateGitHubIngestionJob(user.id, job.id, { stage, progress });
      },
      shouldCancel: async () => {
        const cur = await DataRepository.getGitHubIngestionJob(user.id, job.id);
        return Boolean(cur?.cancel_requested);
      },
    });

    snapshot.user_id = user.id;
    snapshot.commit_sha = commitSha;
    await DataRepository.saveGitHubSnapshot(user.id, snapshot);
    const done = await DataRepository.updateGitHubIngestionJob(user.id, job.id, {
      status: 'completed', stage: 'Completed', progress: 100, snapshot_id: snapshot.id, completed_at: new Date().toISOString(), error: null,
    });
    return NextResponse.json({ ok: true, job: done, snapshot: { id: snapshot.id, repo: snapshot.repo, branch: snapshot.branch, commit_sha: snapshot.commit_sha, analyzed_at: snapshot.analyzed_at, file_count_scanned: snapshot.file_count_scanned, files_skipped: snapshot.files_skipped, concept_count: snapshot.concepts.length, evidence_count: snapshot.evidence.length, summary: snapshot.summary } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Ingestion failed';
    if (msg === 'CANCELED') {
      const canceled = await DataRepository.updateGitHubIngestionJob(user.id, job.id, { status: 'canceled', stage: 'Canceled', completed_at: new Date().toISOString(), error: null });
      return NextResponse.json({ ok: false, canceled: true, job: canceled }, { status: 200 });
    }
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403) {
      const conn = await DataRepository.getGitHubConnection(user.id);
      if (conn) await DataRepository.setGitHubConnection(user.id, { ...conn, connected: false, revoked_at: new Date().toISOString(), last_error: 'GitHub authorization expired/revoked. Reconnect required.', updated_at: new Date().toISOString() });
      await DataRepository.updateGitHubIngestionJob(user.id, job.id, { status: 'failed', stage: 'GitHub authorization expired', error: 'GitHub authorization expired/revoked. Reconnect required.', completed_at: new Date().toISOString() });
      return NextResponse.json({ error: 'GitHub authorization expired/revoked. Reconnect required.' }, { status: 401 });
    }
    await DataRepository.updateGitHubIngestionJob(user.id, job.id, { status: 'failed', stage: 'Failed', error: msg.slice(0, 300), completed_at: new Date().toISOString() });
    return NextResponse.json({ error: 'GitHub ingestion failed', detail: msg.slice(0, 200) }, { status: 500 });
  }
}
