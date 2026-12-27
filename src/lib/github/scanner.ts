import { createHash } from 'node:crypto';
import type { GitHubEvidence, GitHubInferredConcept, GitHubRepoSnapshot, GitHubRepoRef } from '@/types';
import { fetchRepoFileText, fetchRepoTree } from './api';

const MAX_FILES = 60;
const MAX_FILE_BYTES = 120_000;
const MAX_TOTAL_BYTES = 900_000;
const MAX_EVIDENCE = 120;

const SKIP_DIRS = ['node_modules/', '.git/', 'dist/', 'build/', '.next/', 'coverage/', 'vendor/', '.venv/', 'venv/', '__pycache__/', '.turbo/', 'out/'];
const SKIP_FILES = [/\.lock$/i, /package-lock\.json$/i, /pnpm-lock\.yaml$/i, /yarn\.lock$/i, /\.min\./i, /\.map$/i, /\.png$/i, /\.jpg$/i, /\.jpeg$/i, /\.gif$/i, /\.pdf$/i, /\.zip$/i, /\.mp4$/i, /\.mp3$/i, /\.woff2?$/i, /\.ttf$/i, /\.ico$/i, /\.env(\.|$)/i, /(^|\/)\.env/i, /\.pem$/i, /\.key$/i, /id_rsa/i];
const ALLOW_EXT = /\.(md|txt|json|ya?ml|toml|ts|tsx|js|jsx|mjs|cjs|py|go|java|rb|php|rs|sql|graphql|gql|prisma|css|scss|html|vue|svelte|sh)$/i;
const PRIORITY = [
  { rx: /^README(\.|$)/i, w: 100, kind: 'readme' as const },
  { rx: /package\.json$/i, w: 98, kind: 'dependency' as const },
  { rx: /pyproject\.toml$|requirements\.txt$|go\.mod$|Cargo\.toml$|pom\.xml$|build\.gradle$/i, w: 96, kind: 'dependency' as const },
  { rx: /next\.config|vite\.config|tsconfig\.json|tailwind\.config|playwright\.config|vitest\.config|eslint/i, w: 85, kind: 'config' as const },
  { rx: /dockerfile|docker-compose|\.github\/workflows|vercel\.json|fly\.toml|render\.yaml/i, w: 84, kind: 'ci' as const },
  { rx: /schema|migration|prisma|entity|model/i, w: 82, kind: 'source' as const },
  { rx: /route\.|controller|service|api|handler|server|app\//i, w: 80, kind: 'api' as const },
  { rx: /auth|middleware|security|permission/i, w: 80, kind: 'source' as const },
  { rx: /test|spec\./i, w: 60, kind: 'test' as const },
  { rx: /src\/|lib\/|app\/|pages\/|components\//i, w: 55, kind: 'source' as const },
  { rx: /docs?\//i, w: 50, kind: 'doc' as const },
];

function shouldSkip(path: string, size?: number): boolean {
  if (SKIP_DIRS.some((d) => path.includes(d))) return true;
  if (SKIP_FILES.some((rx) => rx.test(path))) return true;
  if (size && size > MAX_FILE_BYTES) return true;
  const base = path.split('/').pop() || path;
  if (!ALLOW_EXT.test(base) && !/^README(\.|$)/i.test(base) && !/^Dockerfile$/i.test(base)) {
    // allow extensionless Dockerfile/Makefile? keep limited
    if (!/^Makefile$/i.test(base)) return true;
  }
  return false;
}

function scorePath(path: string): { score: number; kind: GitHubEvidence['kind'] } {
  for (const p of PRIORITY) if (p.rx.test(path)) return { score: p.w - Math.min(30, Math.floor(path.length / 20)), kind: p.kind };
  return { score: 10, kind: 'other' };
}

function redact(text: string): string {
  return text
    .replace(/(ghp_[A-Za-z0-9]{20,})/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/(github_pat_[A-Za-z0-9_]{20,})/g, '[REDACTED_GITHUB_TOKEN]')
    .replace(/(AIza[0-9A-Za-z\-_]{20,})/g, '[REDACTED_KEY]')
    .replace(/(sk-[A-Za-z0-9]{20,})/g, '[REDACTED_KEY]')
    .replace(/(-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----)/g, '[REDACTED_PRIVATE_KEY]')
    .replace(/(password\s*[:=]\s*[^\s"']+)/ig, 'password=[REDACTED]')
    .replace(/(secret\s*[:=]\s*[^\s"']+)/ig, 'secret=[REDACTED]');
}

function excerpt(text: string, max = 900): string {
  const clean = redact(text).replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  if (clean.length <= max) return clean.trim();
  return clean.slice(0, max).trim() + '\n...[truncated]';
}

function sha256(s: string): string { return createHash('sha256').update(s).digest('hex').slice(0, 16); }

function detectByRegex(texts: Array<{ path: string; text: string }>, patterns: Array<{ label: string; rx: RegExp }>, limit = 20): string[] {
  const out: string[] = [];
  for (const { text } of texts) {
    for (const p of patterns) {
      if (p.rx.test(text) && !out.includes(p.label)) out.push(p.label);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export async function scanGitHubRepo(params: {
  token: string;
  repo: GitHubRepoRef;
  branch: string;
  commitSha: string;
  onProgress?: (stage: string, progress: number) => Promise<void> | void;
  shouldCancel?: () => Promise<boolean> | boolean;
}): Promise<GitHubRepoSnapshot> {
  const { token, repo, branch, commitSha } = params;
  const owner = repo.owner;
  const name = repo.name;
  await params.onProgress?.('Listing repository tree…', 10);
  const tree = await fetchRepoTree(token, owner, name, commitSha);
  const candidates = tree
    .filter((n) => n.type === 'blob' && typeof n.path === 'string')
    .filter((n) => !shouldSkip(n.path, n.size))
    .map((n) => ({ ...n, ...scorePath(n.path) }))
    .sort((a, b) => b.score - a.score || (a.size || 0) - (b.size || 0))
    .slice(0, MAX_FILES * 2);

  const evidence: GitHubEvidence[] = [];
  const scannedTexts: Array<{ path: string; text: string; kind: GitHubEvidence['kind'] }> = [];
  let totalBytes = 0;
  let filesScanned = 0;
  let filesSkipped = Math.max(0, tree.length - candidates.length);

  for (let i = 0; i < candidates.length && filesScanned < MAX_FILES && totalBytes < MAX_TOTAL_BYTES; i++) {
    if (await params.shouldCancel?.()) throw new Error('CANCELED');
    const node = candidates[i];
    await params.onProgress?.(`Scanning ${node.path}`, 15 + Math.floor((i / Math.max(1, candidates.length)) * 65));
    let text: string | null = null;
    try {
      text = await fetchRepoFileText(token, owner, name, node.path, commitSha);
    } catch {
      filesSkipped++;
      continue;
    }
    if (!text) { filesSkipped++; continue; }
    const clipped = text.slice(0, MAX_FILE_BYTES);
    const bytes = Buffer.byteLength(clipped, 'utf8');
    if (bytes > MAX_FILE_BYTES) { filesSkipped++; continue; }
    totalBytes += bytes;
    filesScanned++;
    const kind = node.kind;
    scannedTexts.push({ path: node.path, text: clipped, kind });
    if (evidence.length < MAX_EVIDENCE) {
      evidence.push({
        id: `ev_${sha256(`${repo.full_name}:${commitSha}:${node.path}`)}`,
        repo_full_name: repo.full_name,
        branch,
        commit_sha: commitSha,
        path: node.path,
        excerpt: excerpt(clipped, node.path.toLowerCase().startsWith('readme') ? 1800 : 900),
        kind,
        captured_at: new Date().toISOString(),
      });
    }
  }

  await params.onProgress?.('Building evidence-backed project profile…', 88);
  const joined = scannedTexts.map((t) => `FILE ${t.path}\n${t.text}`).join('\n\n').slice(0, 250_000);
  const languages = detectByRegex(scannedTexts, [
    { label: 'TypeScript', rx: /\.tsx?$|\"typescript\"|tsconfig\.json/i },
    { label: 'JavaScript', rx: /\.jsx?$|\"javascript\"/i },
    { label: 'Python', rx: /\.py$|requirements\.txt|pyproject\.toml/i },
    { label: 'Go', rx: /\.go$|go\.mod/i },
    { label: 'Java', rx: /\.java$|pom\.xml|build\.gradle/i },
    { label: 'Rust', rx: /\.rs$|Cargo\.toml/i },
    { label: 'SQL', rx: /\.sql$|\bSELECT\b|\bCREATE TABLE\b/i },
  ]);
  const frameworks = detectByRegex(scannedTexts, [
    { label: 'Next.js', rx: /next\.config|from ['"]next|next\/app|next\/document/i },
    { label: 'React', rx: /from ['"]react['"]|react-dom/i },
    { label: 'Express', rx: /from ['"]express['"]|require\(['"]express['"]\)/i },
    { label: 'FastAPI', rx: /from fastapi|FastAPI\(/i },
    { label: 'Django', rx: /django|manage\.py/i },
    { label: 'Flask', rx: /from flask|Flask\(/i },
    { label: 'Tailwind CSS', rx: /tailwindcss|tailwind\.config/i },
    { label: 'Prisma', rx: /prisma|schema\.prisma/i },
    { label: 'Firebase', rx: /firebase\/|firebase-admin|initializeApp\(/i },
    { label: 'Playwright', rx: /@playwright\/test|playwright\.config/i },
    { label: 'Vitest', rx: /vitest|describe\(|it\(/i },
  ]);
  const deps = detectByRegex(scannedTexts, [
    { label: 'zod', rx: /"zod"|'zod'|from ['"]zod['"]/i },
    { label: 'firebase', rx: /"firebase"|"firebase-admin"/i },
    { label: 'next', rx: /"next"\s*:/i },
    { label: 'react', rx: /"react"\s*:/i },
    { label: 'prisma', rx: /"@prisma\/client"|"prisma"/i },
  ], 30);
  const scripts = detectByRegex(scannedTexts, [
    { label: 'build', rx: /"build"\s*:/i },
    { label: 'test', rx: /"test"\s*:/i },
    { label: 'lint', rx: /"lint"\s*:/i },
    { label: 'typecheck', rx: /"typecheck"\s*:/i },
    { label: 'e2e', rx: /"test:e2e"|"e2e"/i },
  ], 20);
  const apiSignals = detectByRegex(scannedTexts, [
    { label: 'REST route handlers', rx: /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b|app\.(get|post|put|delete)\(/ },
    { label: 'GraphQL', rx: /\bgraphql\b|type Query|type Mutation/i },
    { label: 'Webhooks/callbacks', rx: /webhook|callback/i },
  ]);
  const dataSignals = detectByRegex(scannedTexts, [
    { label: 'Database/persistence', rx: /\b(prisma|firestore|postgres|mysql|mongodb|sqlite|redis)\b/i },
    { label: 'Schema/model definitions', rx: /model\s+\w+\s+\{|createTable|schema/i },
  ]);
  const authSignals = detectByRegex(scannedTexts, [
    { label: 'Authentication/session', rx: /\bauth\b|session|jwt|oauth|next-auth|firebase auth/i },
    { label: 'Authorization/roles', rx: /role|permission|authorize|protected route/i },
  ]);
  const testingSignals = detectByRegex(scannedTexts, [
    { label: 'Unit/integration tests', rx: /vitest|jest|describe\(|it\(/i },
    { label: 'E2E tests', rx: /playwright|cypress/i },
  ]);
  const infraSignals = detectByRegex(scannedTexts, [
    { label: 'CI workflow', rx: /\.github\/workflows|workflow_dispatch|runs-on:/i },
    { label: 'Docker/containerization', rx: /Dockerfile|docker-compose/i },
    { label: 'Vercel deployment config', rx: /vercel\.json|VERCEL/i },
  ]);
  const architectureSignals = detectByRegex(scannedTexts, [
    { label: 'App Router / route-based UI', rx: /src\/app\/|app\/api\//i },
    { label: 'Componentized UI', rx: /components\/|export default function .*Page/i },
    { label: 'Server/client separation', rx: /'use client'|server-only|route\.ts/i },
  ]);
  const riskyClaimSignals = detectByRegex(scannedTexts, [
    { label: 'Performance/scale claim needs evidence', rx: /\b(latency|throughput|scale|optimized|fast|real-time|99\.9%)\b/i },
    { label: 'Security claim needs evidence', rx: /\b(secure|encrypted|enterprise-grade|production-ready)\b/i },
  ]);

  const readme = scannedTexts.find((t) => /^README(\.|$)/i.test(t.path.split('/').pop() || ''));
  const readmeSummary = readme ? excerpt(readme.text, 500) : undefined;

  const concepts: GitHubInferredConcept[] = [];
  const addConcept = (concept: string, role: GitHubInferredConcept['role'], confidence: GitHubInferredConcept['confidence'], why: string, evidencePaths: string[]) => {
    if (!concept || concepts.some((c) => c.concept.toLowerCase() === concept.toLowerCase())) return;
    const evidence_ids = evidence.filter((e) => evidencePaths.some((p) => e.path.toLowerCase().includes(p.toLowerCase()))).slice(0, 4).map((e) => e.id);
    const finalIds = evidence_ids.length > 0 ? evidence_ids : evidence.slice(0, 1).map((e) => e.id);
    concepts.push({ id: `gc_${sha256(concept)}`, concept, role, confidence, why, evidence_ids: finalIds });
  };

  for (const fw of frameworks) addConcept(fw, 'implementation', 'verified', `Detected from repository files/configuration.`, [fw.toLowerCase().split(' ')[0], 'package.json', 'config']);
  for (const lang of languages.slice(0, 4)) addConcept(`${lang} codebase`, 'fundamental', 'verified', 'Detected from source/config files.', [lang.toLowerCase(), 'tsconfig', 'package.json', 'pyproject']);
  for (const s of apiSignals) addConcept(s, 'implementation', 'verified', 'Detected API surface in source.', ['route', 'api', 'controller', 'server']);
  for (const s of dataSignals) addConcept(s, 'dependency', dataSignals.length ? 'verified' : 'inferred', 'Detected data/storage related code.', ['prisma', 'schema', 'db', 'firebase']);
  for (const s of authSignals) addConcept(s, 'failure_point', 'verified', 'Detected auth/security-related code paths.', ['auth', 'middleware', 'session']);
  for (const s of testingSignals) addConcept(s, 'supporting', 'verified', 'Detected automated tests/config.', ['test', 'spec', 'playwright', 'vitest']);
  for (const s of infraSignals) addConcept(s, 'supporting', 'verified', 'Detected deployment/CI configuration.', ['docker', 'workflow', 'vercel']);
  if (readmeSummary) addConcept('Repository documentation', 'supporting', readmeSummary.length > 80 ? 'verified' : 'inferred', 'README/docs were scanned.', ['readme']);
  if (riskyClaimSignals.length) addConcept('Claims needing verification', 'failure_point', 'inferred', 'Repository contains performance/security claims or signals that require concrete evidence.', ['readme', 'docs']);

  // Keep concept set bounded.
  const boundedConcepts = concepts.slice(0, 24);

  return {
    id: `ghsnap_${sha256(`${repo.full_name}:${commitSha}:${Date.now()}`)}`,
    user_id: '',
    repo,
    branch,
    commit_sha: commitSha,
    analyzed_at: new Date().toISOString(),
    scanner_version: 'v1-bounded-evidence',
    file_count_scanned: filesScanned,
    files_skipped: filesSkipped,
    evidence,
    concepts: boundedConcepts,
    summary: {
      languages, frameworks, dependencies: deps, scripts, architecture_signals: architectureSignals,
      api_signals: apiSignals, data_signals: dataSignals, auth_signals: authSignals,
      testing_signals: testingSignals, infra_signals: infraSignals, risky_claim_signals: riskyClaimSignals,
      readme_summary: readmeSummary,
    },
  };
}
