import { createHash } from 'node:crypto';
import type { GitHubEvidence, GitHubInferredConcept, GitHubRepoSnapshot, GitHubRepoRef, ProjectIntelligenceProfile, ProjectIntelligenceFinding, ProjectIntelligenceEvidenceRef } from '@/types';
import { fetchRepoFileText, fetchRepoTree } from './api';
import { redactRepoText as redact } from '../redact';
export { redactRepoText } from '../redact';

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
  if (/^readme(\.|$)/i.test(path)) return { score: 100, kind: 'readme' };
  if (/(^|\/)docs?\/|\.(?:mdx?|txt|rst|adoc)$/i.test(path) && !/requirements\.txt$/i.test(path)) return { score: 50, kind: 'doc' };
  for (const p of PRIORITY) if (p.rx.test(path)) return { score: p.w - Math.min(30, Math.floor(path.length / 20)), kind: p.kind };
  return { score: 10, kind: 'other' };
}

function excerpt(text: string, max = 900): string {
  const clean = redact(text).replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  if (clean.length <= max) return clean.trim();
  return clean.slice(0, max).trim() + '\n...[truncated]';
}

function sha256(s: string): string { return createHash('sha256').update(s).digest('hex').slice(0, 16); }

interface DetectionPattern {
  label: string;
  /** Content regex (tested against file content, or path when pathOnly is set). */
  rx: RegExp;
  /** Optional explicit path regex; when provided, both path and content are checked. */
  pathRx?: RegExp;
  /** When true, only the path is tested. */
  pathOnly?: boolean;
}

/** Path-aware signal detection: prevents e.g. `.tsx?$` or workflow names matching prose in a README. */
export function detectByRegex(texts: Array<{ path: string; text: string }>, patterns: DetectionPattern[], limit = 20): string[] {
  const out: string[] = [];
  const push = (label: string) => {
    if (!out.includes(label)) out.push(label);
  };
  const test = (rx: RegExp, value: string) => {
    rx.lastIndex = 0;
    return rx.test(value);
  };
  for (const p of patterns) {
    for (const { path, text } of texts) {
      const isProse = scorePath(path).kind === 'doc' || scorePath(path).kind === 'readme';
      if (isProse && !p.pathOnly) continue;
      const matched = p.pathOnly
        ? test(p.rx, path)
        : p.pathRx
          ? test(p.pathRx, path) || (!isProse && test(p.rx, text))
          : (!isProse && test(p.rx, text)) || (p.rx.test(path));
      if (matched) {
        push(p.label);
        break;
      }
    }
    if (out.length >= limit) return out.slice(0, limit);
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
  const { tree, truncated } = await fetchRepoTree(token, owner, name, commitSha);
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
  if (truncated) filesSkipped += 1;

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
    scannedTexts.push({ path: node.path, text: redact(clipped), kind });
    if (evidence.length < MAX_EVIDENCE) {
      const snippet = redact(clipped).replace(/\r\n/g,'\n').slice(0, kind === 'readme' ? 1800 : 900).trimEnd();
      const lineCount = snippet.split('\n').length;
      evidence.push({
        id: `ev_${sha256(`${repo.full_name}:${commitSha}:${node.path}`)}`,
        repo_full_name: repo.full_name,
        branch,
        commit_sha: commitSha,
        path: node.path,
        start_line: 1,
        end_line: lineCount,
        excerpt: snippet,
        kind,
        captured_at: new Date().toISOString(),
      });
    }
  }

  await params.onProgress?.('Building evidence-backed project profile…', 88);
  const languages = detectByRegex(scannedTexts, [
    { label: 'TypeScript', rx: /"typescript"\s*:|\"typescript\"|from ['"].+\.tsx?['"]/i, pathRx: /\.tsx?$|tsconfig\.json$/i },
    { label: 'JavaScript', rx: /"javascript"\s*:|from ['"].+\.jsx?['"]/i, pathRx: /\.jsx?$/i },
    { label: 'Python', rx: /from \w+ import|def \w+\(/, pathRx: /\.py$|requirements\.txt$|pyproject\.toml$/i },
    { label: 'Go', rx: /\bpackage \w+/i, pathRx: /\.go$|go\.mod$/i },
    { label: 'Java', rx: /public class \w+/i, pathRx: /\.java$|pom\.xml$|build\.gradle$/i },
    { label: 'Rust', rx: /\bfn \w+\(/i, pathRx: /\.rs$|Cargo\.toml$/i },
    { label: 'SQL', rx: /\bSELECT\b|\bCREATE TABLE\b/i, pathRx: /\.sql$/i },
  ]);
  const frameworks = detectByRegex(scannedTexts, [
    { label: 'Next.js', rx: /from ['"]next|next\/app|next\/document/i, pathRx: /next\.config|src\/app\/|next\.env/i },
    { label: 'React', rx: /from ['"]react['"]|react-dom/i, pathRx: /\.tsx$|\.jsx$/i },
    { label: 'Express', rx: /from ['"]express['"]|require\(['"]express['"]\)/i },
    { label: 'FastAPI', rx: /from fastapi|FastAPI\(/i },
    { label: 'Django', rx: /\bdjango\b/i, pathRx: /manage\.py$/i },
    { label: 'Flask', rx: /from flask|Flask\(/i },
    { label: 'Tailwind CSS', rx: /tailwindcss/i, pathRx: /tailwind\.config/i },
    { label: 'Prisma', rx: /\bprisma\b/i, pathRx: /schema\.prisma$/i },
    { label: 'Firebase', rx: /firebase\/|firebase-admin|initializeApp\(/i, pathRx: /firebase\.json$/i },
    { label: 'Playwright', rx: /@playwright\/test/i, pathRx: /playwright\.config/i },
    { label: 'Vitest', rx: /from ['"]vitest['"]|defineConfig\(\{[^}]*test:/i, pathRx: /vitest\.config/i },
  ]);
  const deps = detectByRegex(scannedTexts, [
    { label: 'zod', rx: /"zod"\s*:|'zod'\s*:|from ['"]zod['"]/i },
    { label: 'firebase', rx: /"firebase"\s*:|"firebase-admin"\s*:/i },
    { label: 'next', rx: /"next"\s*:/i },
    { label: 'react', rx: /"react"\s*:/i },
    { label: 'prisma', rx: /"@prisma\/client"\s*:|"prisma"\s*:/i },
  ], 30);
  const scripts = detectByRegex(scannedTexts, [
    { label: 'build', rx: /"build"\s*:/i },
    { label: 'test', rx: /"test"\s*:/i },
    { label: 'lint', rx: /"lint"\s*:/i },
    { label: 'typecheck', rx: /"typecheck"\s*:/i },
    { label: 'e2e', rx: /"test:e2e"\s*:|"e2e"\s*:/i },
  ], 20);
  const apiSignals = detectByRegex(scannedTexts, [
    { label: 'REST route handlers', rx: /export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b|app\.(get|post|put|delete)\(/, pathRx: /(^|\/)routes?\//i },
    { label: 'GraphQL', rx: /\bgraphql\b|type Query|type Mutation/i },
    { label: 'Webhooks/callbacks', rx: /webhook/i, pathRx: /webhook|callback/i },
  ]);
  const dataSignals = detectByRegex(scannedTexts, [
    { label: 'Database/persistence', rx: /\b(prisma|firestore|postgres|mysql|mongodb|sqlite|redis)\b/i },
    { label: 'Schema/model definitions', rx: /model\s+\w+\s+\{|createTable/i, pathRx: /schema|migration|prisma|entity|model/i },
  ]);
  const authSignals = detectByRegex(scannedTexts, [
    { label: 'Authentication/session', rx: /\bauth\b|session|jwt|oauth|next-auth|firebase auth/i, pathRx: /auth|session|security/i },
    { label: 'Authorization/roles', rx: /\brole\b|permission|authorize|protected route/i },
  ]);
  const testingSignals = detectByRegex(scannedTexts, [
    { label: 'Unit/integration tests', rx: /vitest|jest|describe\(/i, pathRx: /\.(test|spec)\./i },
    { label: 'E2E tests', rx: /@playwright\/test|playwright\.config|cypress/i, pathRx: /e2e|playwright|cypress/i },
  ]);
  const infraSignals = detectByRegex(scannedTexts, [
    { label: 'CI workflow', rx: /workflow_dispatch|runs-on:/i, pathRx: /\.github\/workflows/i },
    { label: 'Docker/containerization', rx: /FROM \w+/i, pathRx: /Dockerfile|docker-compose/i },
    { label: 'Vercel deployment config', rx: /"framework"\s*:/i, pathRx: /vercel\.json$/i },
  ]);
  const architectureSignals = detectByRegex(scannedTexts, [
    { label: 'App Router / route-based UI', rx: /from ['"]next\/|export\s+default\s+function/, pathRx: /^src\/app\/|^app\//i },
    { label: 'Componentized UI', rx: /export default function .*Page/i, pathRx: /components\//i },
    { label: 'Server/client separation', rx: /'use client'|server-only/i, pathRx: /route\.ts$/i },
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
    const evidence_ids = evidence
      .filter((e) => evidencePaths.some((p) => e.path.toLowerCase().includes(p.toLowerCase())))
      .slice(0, 4)
      .map((e) => e.id);
    // Never attach unrelated evidence[0] just to make a concept look grounded.
    const finalConfidence = evidence_ids.length === 0 && confidence === 'verified' ? 'inferred' : confidence;
    concepts.push({ id: `gc_${sha256(concept)}`, concept, role, confidence: finalConfidence, why, evidence_ids });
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

  const snapshot: GitHubRepoSnapshot = {
    id: `ghsnap_${sha256(`${repo.full_name}:${commitSha}:${Date.now()}`)}`,
    user_id: '',
    repo: { ...repo, description: repo.description && redact(repo.description) },
    branch,
    commit_sha: commitSha,
    analyzed_at: new Date().toISOString(),
    scanner_version: 'v2-project-intelligence',
    file_count_scanned: filesScanned,
    files_skipped: filesSkipped,
    tree_truncated: truncated,
    evidence,
    concepts: boundedConcepts,
    summary: {
      languages, frameworks, dependencies: deps, scripts, architecture_signals: architectureSignals,
      api_signals: apiSignals, data_signals: dataSignals, auth_signals: authSignals,
      testing_signals: testingSignals, infra_signals: infraSignals, risky_claim_signals: riskyClaimSignals,
      readme_summary: readmeSummary,
    },
  };
  (snapshot as GitHubRepoSnapshot & { intelligence_profile?: ProjectIntelligenceProfile }).intelligence_profile = buildProjectIntelligenceProfile(snapshot, scannedTexts);
  return snapshot;
}

function evRef(e: GitHubEvidence, why: string, identifier?: string): ProjectIntelligenceEvidenceRef {
  return { repo: e.repo_full_name, branch: e.branch, commit_sha: e.commit_sha, path: e.path, start_line: e.start_line, end_line: e.end_line, excerpt: e.excerpt.slice(0, 320), identifier, why };
}

function finding(summary: string, evidence: ProjectIntelligenceEvidenceRef[], confidence?: ProjectIntelligenceFinding['confidence']): ProjectIntelligenceFinding {
  const refs = evidence.slice(0, 4);
  // Invariant: a finding can never be `verified` or `inferred` without supporting evidence refs.
  const conf = refs.length === 0 ? 'unknown' : (confidence || 'verified');
  return { summary, confidence: conf, evidence: refs };
}

function pickEvidence(evidence: GitHubEvidence[], preds: Array<(e: GitHubEvidence) => boolean>, why: string, limit = 3): ProjectIntelligenceEvidenceRef[] {
  const out: ProjectIntelligenceEvidenceRef[] = [];
  for (const p of preds) {
    const found = evidence.find((e) => p(e) && !out.some((o) => o.path === e.path && o.start_line === e.start_line));
    if (found) out.push(evRef(found, why));
    if (out.length >= limit) break;
  }
  return out;
}

function findIdentifier(text: string, patterns: RegExp[]): string | undefined {
  for (const rx of patterns) { const m = text.match(rx); if (m) return m[1] || m[0]; }
  return undefined;
}

export function buildProjectIntelligenceProfile(snapshot: GitHubRepoSnapshot, scannedTexts?: Array<{ path: string; text: string; kind: GitHubEvidence['kind'] }>): ProjectIntelligenceProfile {
  const allEvidence = snapshot.evidence || [];
  const evidence = allEvidence.filter(e => !['readme','doc'].includes(e.kind) && !['readme','doc'].includes(scorePath(e.path).kind));
  const s = snapshot.summary;
  const textFor = (pred: (p: string) => boolean) => (scannedTexts || []).find((t) => pred(t.path));
  const readme = textFor((p) => /^readme(\.|$)/i.test(p.split('/').pop() || ''));
  const pkg = textFor((p) => /package\.json$/i.test(p));
  scannedTexts = evidence.map(e => ({path: e.path, kind: e.kind, text: e.excerpt}));
  const api = textFor((p) => /route\.|controller|api\/|handler/i.test(p));

  const purposeEv = pickEvidence(allEvidence, [(e)=>/readme/i.test(e.path)], 'Declared purpose in README');
  const purposeSummary = readme
    ? `README indicates (unverified prose): ${excerpt(readme.text, 220).replace(/\n+/g,' ').trim()}`
    : (snapshot.repo.description ? `Repository description (metadata claim): ${redact(snapshot.repo.description)}` : 'Purpose not explicitly stated in scanned evidence.');
  const purpose = finding(purposeSummary, purposeEv, readme || snapshot.repo.description ? 'inferred' : 'unknown');

  const users = finding(
    readme && /user|customer|developer|admin|student|candidate/i.test(readme.text)
      ? `README mentions intended users/context: ${excerpt((readme.text.match(/.{0,80}(user|customer|developer|admin|student|candidate).{0,120}/i)||[''])[0], 180)}`
      : 'Intended users are not explicitly evidenced; avoid assuming audience beyond repository artifacts.',
    pickEvidence(allEvidence, [(e)=>/readme/i.test(e.path)], 'Closest user/audience mention'),
    readme && /user|customer|developer|admin|student|candidate/i.test(readme.text) ? 'inferred' : 'unknown'
  );

  const nonDoc = (e: GitHubEvidence) => e.kind !== 'readme' && e.kind !== 'doc' && !/^readme(\.|$)/i.test(e.path.split('/').pop() || '');
  const stackFindings: ProjectIntelligenceFinding[] = [];
  if (s.languages.length) stackFindings.push(finding(`Languages detected: ${s.languages.join(', ')}.`, pickEvidence(evidence, [e=>nonDoc(e) && /\.(ts|tsx|js|jsx|py|go|java|rs|sql)$/i.test(e.path), e=>nonDoc(e) && /tsconfig|package\.json|pyproject|go\.mod/i.test(e.path)], 'Language/config evidence'), 'verified'));
  if (s.frameworks.length) stackFindings.push(finding(`Frameworks/libraries detected: ${s.frameworks.join(', ')}.`, pickEvidence(evidence, [e=>nonDoc(e) && /package\.json|config|next|vite|tailwind/i.test(e.path), e=>nonDoc(e) && /\.(tsx|jsx|vue|svelte)$/i.test(e.path)], 'Framework/config evidence'), 'verified'));
  if (s.dependencies.length) stackFindings.push(finding(`Key dependencies: ${s.dependencies.join(', ')}.`, pickEvidence(evidence, [e=>nonDoc(e) && /package\.json|requirements|go\.mod|cargo\.toml|pyproject/i.test(e.path)], 'Dependency manifest evidence'), 'verified'));
  if (s.scripts.length) stackFindings.push(finding(`Build/test scripts: ${s.scripts.join(', ')}.`, pickEvidence(evidence, [e=>nonDoc(e) && /package\.json|Makefile|pyproject/i.test(e.path)], 'Script evidence'), 'verified'));
  if (stackFindings.length === 0) stackFindings.push(finding('No stack signals detected from scanned files.', [], 'unknown'));

  const moduleFiles = evidence.filter((e)=>/src\/|app\/|lib\/|components\/|pages\/|server\/|api\//i.test(e.path)).slice(0, 8);
  const modules = moduleFiles.length ? moduleFiles.map((e)=>finding(`Module/file: ${e.path}`, [evRef(e, 'Module/component file present in scanned tree')], 'verified')) : [finding('No clear module structure detected in scanned subset.', [], 'unknown')];

  const frontend = finding(
    s.frameworks.some((f)=>/Next|React|Vue|Svelte|Tailwind/i.test(f)) || evidence.some((e)=>/components\/|page\.tsx|layout\.tsx|ui\./i.test(e.path))
      ? `Frontend signals: ${[...s.frameworks.filter((f)=>/Next|React|Vue|Svelte|Tailwind/i.test(f)), ...s.architecture_signals.filter((x)=>/Component|App Router|UI/i.test(x))].join(', ') || 'UI components/routes detected'}.`
      : 'No frontend/UI layer clearly evidenced in scanned files.',
    pickEvidence(evidence, [e=>/page\.tsx|layout\.tsx|components\/|ui\./i.test(e.path), e=>/next\.config|tailwind/i.test(e.path)], 'Frontend evidence'),
    s.frameworks.some((f)=>/Next|React|Vue|Svelte|Tailwind/i.test(f)) || evidence.some((e)=>/components\/|page\.tsx|layout\.tsx/i.test(e.path)) ? 'verified' : 'unknown'
  );
  const backend = finding(
    s.api_signals.length || evidence.some((e)=>/route\.ts|controller|server|handler/i.test(e.path))
      ? `Backend/API signals: ${s.api_signals.join(', ') || 'server handlers detected'}.`
      : 'No backend/API layer clearly evidenced in scanned files.',
    pickEvidence(evidence, [e=>/route\.ts|controller|service|server|handler/i.test(e.path), e=>/api\//i.test(e.path)], 'Backend evidence'),
    s.api_signals.length || evidence.some((e)=>/route\.ts|controller|server|handler/i.test(e.path)) ? 'verified' : 'unknown'
  );
  const architectureOverview = finding(
    s.architecture_signals.length ? `Architecture signals: ${s.architecture_signals.join(', ')}.` : 'Architecture could not be confidently inferred from scanned subset.',
    pickEvidence(evidence, [e=>/app\/|src\/|server|route\.ts|README/i.test(e.path)], 'Architecture evidence'),
    s.architecture_signals.length ? 'inferred' : 'unknown'
  );

  const apiItems = s.api_signals.map(sig => {
    const signal = /graphql/i.test(sig) ? /\bgraphql\b|type Query|type Mutation/i :
      /webhook/i.test(sig) ? /webhook|callback/i : /(?:app|router)\.(?:post|get|put|patch|delete)\(|export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/;
    return finding(sig, pickEvidence(evidence, [e=>signal.test(e.excerpt)], `Evidence for ${sig}`), 'verified');
  });
  for (const file of evidence.filter(e => e.kind !== 'test')) {
    const lines = file.excerpt.split('\n');
    for (const [index,line] of lines.entries()) {
      const route = line.match(/^\s*(?:app|router)\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/);
      if (!route || apiItems.length >= 12) continue;
      const identifier = `${route[1].toUpperCase()} ${route[2]}`;
      const location = (file.start_line || 1) + index;
      const ref = evRef({...file, start_line:location, end_line:location, excerpt:line}, 'Route registration', identifier);
      apiItems.push(finding(identifier,[ref],'verified'));
    }
  }
  const apiEv = api ? evidence.find((e) => e.path === api.path) : undefined;
  if (api && apiEv && apiItems.length === 0) apiItems.push(finding(`API/handler logic present in ${api.path}.`, [evRef(apiEv, 'API handler file', findIdentifier(api.text, [/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)/, /function\s+([A-Za-z0-9_]+)/]))], 'verified'));
  if (apiItems.length === 0) apiItems.push(finding('No explicit API/integration endpoints detected.', [], 'unknown'));

  const schemaFinding = finding(
    s.data_signals.length ? `Data/storage signals: ${s.data_signals.join(', ')}.` : 'No schema/data model evidence detected.',
    pickEvidence(evidence, [e=>/schema|migration|prisma|entity|model|db|firestore/i.test(e.path)], 'Data/schema evidence'),
    s.data_signals.length ? 'verified' : 'unknown'
  );
  const entities = (scannedTexts||[]).filter(t=>/schema|model|entity|type/i.test(t.path)).slice(0,5).map((t)=>{
    const idf = findIdentifier(t.text, [/model\s+([A-Za-z0-9_]+)/, /interface\s+([A-Za-z0-9_]+)/, /type\s+([A-Za-z0-9_]+)\s*=/, /CREATE TABLE\s+([A-Za-z0-9_]+)/i]);
    const ev = evidence.find(e=>e.path===t.path);
    return finding(idf ? `Entity/type: ${idf} (${t.path})` : `Data definition in ${t.path}`, ev ? [evRef(ev,'Entity/schema definition',idf)] : [], ev ? 'verified' : 'unknown');
  });
  const stateManagement = finding(
    evidence.some(e=>/store|context|redux|zustand|state/i.test(e.path)) ? 'State management related files detected.' : 'No explicit client state-management library/file detected; state handling may be local or server-driven.',
    pickEvidence(evidence, [e=>/store|context|redux|zustand|state/i.test(e.path), e=>/page\.tsx|layout\.tsx/i.test(e.path)], 'State management evidence'),
    evidence.some(e=>/store|context|redux|zustand|state/i.test(e.path)) ? 'verified' : 'inferred'
  );

  const authFinding = finding(
    s.auth_signals.length ? `Auth/security signals: ${s.auth_signals.join(', ')}.` : 'No authentication/authorization implementation clearly detected.',
    pickEvidence(evidence, [e=>/auth|session|middleware|security|permission/i.test(e.path)], 'Auth/security evidence'),
    s.auth_signals.length ? 'verified' : 'unknown'
  );
  const sensitive = (scannedTexts||[]).filter(t=>/secret|token|crypto|env|password|key/i.test(t.path) || /process\.env|SECRET|TOKEN|PRIVATE KEY/i.test(t.text)).slice(0,4).map((t)=>{
    const ev = evidence.find(e=>e.path===t.path);
    return finding(`Sensitive/config surface: ${t.path}`, ev?[evRef(ev,'Sensitive configuration/auth surface (redacted in evidence)', findIdentifier(t.text,[/([A-Z_]{3,}(?:KEY|TOKEN|SECRET|URL))/]))]:[], 'verified');
  });
  if (sensitive.length===0) sensitive.push(finding('No obvious sensitive config files detected in scanned subset (secrets may exist outside scan).', [], 'unknown'));

  const workflows = (scannedTexts||[]).filter(t=>/route\.ts|service|controller|handler|worker|job/i.test(t.path)).slice(0,5).map(t=>{
    const ev=evidence.find(e=>e.path===t.path); const idf=findIdentifier(t.text,[/export\s+async\s+function\s+([A-Za-z0-9_]+)/,/function\s+([A-Za-z0-9_]+)/,/const\s+([A-Za-z0-9_]+)\s*=\s*async/]);
    return finding(`Core workflow/function: ${idf || 'handler'} in ${t.path}`, ev?[evRef(ev,'Core logic/workflow evidence',idf)]:[], ev?'verified':'unknown');
  });
  for (const e of evidence) {
    const match = e.excerpt.match(/(?:const|let)\s+(\w+)\s*=\s*(\w+)\.safeParse\(req\.body\)/);
    if (!match || workflows.length >= 8) continue;
    const ref = evRef(e,'Input validation and branching',match[2]);
    const flow = [`req.body → ${match[2]}.safeParse → ${match[1]}`];
    if (e.excerpt.includes(`!${match[1]}.success`)) flow.push('checks validation failure');
    if (e.excerpt.includes(`${match[1]}.data`)) flow.push('uses parsed data');
    workflows.push(finding(flow.join(' · '),[ref],'verified'));
    entities.push(finding(`Request schema: ${match[2]}`,[ref],'verified'));
  }
  const algorithms = (scannedTexts||[]).filter(t=>/sort|rank|score|match|diff|parse|validate|compute|algorithm/i.test(t.text)).slice(0,4).map(t=>{
    const ev=evidence.find(e=>e.path===t.path); const idf=findIdentifier(t.text,[/function\s+([A-Za-z0-9_]*(?:score|rank|parse|match|compute|validate)[A-Za-z0-9_]*)/i,/const\s+([A-Za-z0-9_]*(?:score|rank|parse|match|compute|validate)[A-Za-z0-9_]*)\s*=/i]);
    return finding(`Notable logic: ${idf || 'computation/validation'} in ${t.path}`, ev?[evRef(ev,'Algorithmic/decision logic evidence',idf)]:[], 'inferred');
  });

  const testingFinding = finding(
    s.testing_signals.length ? `Testing signals: ${s.testing_signals.join(', ')}.` : 'No automated tests detected in scanned subset.',
    pickEvidence(evidence, [e=>/test|spec|playwright|vitest|jest/i.test(e.path)], 'Testing evidence'),
    s.testing_signals.length ? 'verified' : 'unknown'
  );
  const errorHandling = finding(
    (scannedTexts||[]).some(t=>/try\s*\{|catch\s*\(|throw new|NextResponse\.json\(\{ error/.test(t.text)) ? 'Error handling patterns detected (try/catch/explicit error responses).' : 'Error handling not clearly evidenced in scanned subset.',
    pickEvidence(evidence, [e=>/try\s*\{|catch\s*\(|throw new|NextResponse\.json\(\{ error/.test(e.excerpt)], 'Error-handling evidence'),
    (scannedTexts||[]).some(t=>/try\s*\{|catch\s*\(|throw new/.test(t.text)) ? 'inferred' : 'unknown'
  );
  const edgeCases = finding(
    s.risky_claim_signals.length ? `Risk/edge areas to validate: ${s.risky_claim_signals.join(', ')}.` : 'No explicit risky-claim signals detected; edge cases may still be undocumented.',
    pickEvidence(evidence, [e=>/readme|docs|test|route|service/i.test(e.path)], 'Edge-case/risk evidence'),
    s.risky_claim_signals.length ? 'inferred' : 'unknown'
  );

  const deploymentFinding = finding(
    s.infra_signals.length ? `Deployment/CI signals: ${s.infra_signals.join(', ')}.` : 'No deployment/CI configuration detected in scanned subset.',
    pickEvidence(evidence, [e=>/dockerfile|docker-compose|vercel|workflow|render|fly|netlify/i.test(e.path)], 'Deployment evidence'),
    s.infra_signals.length ? 'verified' : 'unknown'
  );
  const observability = finding(
    (scannedTexts||[]).some(t=>/console\.|logger|log\(|Sentry|otel|opentelemetry/i.test(t.text)) ? 'Logging/observability hooks detected in source.' : 'No explicit observability/monitoring integration detected.',
    pickEvidence(evidence, [e=>/console\.|logger|log\(|Sentry|otel|opentelemetry/i.test(e.excerpt)], 'Observability evidence'),
    (scannedTexts||[]).some(t=>/console\.|logger|log\(|Sentry|otel|opentelemetry/i.test(t.text)) ? 'inferred' : 'unknown'
  );

  const decisions: ProjectIntelligenceFinding[] = [];
  const pkgEv = pkg ? evidence.find((e) => e.path === pkg.path) : undefined;
  if (pkg && pkgEv) decisions.push(finding(`Dependency/script choices indicate project priorities (from package manifest).`, [evRef(pkgEv, 'Package manifest decision evidence')], 'inferred'));
  if (s.architecture_signals.length) decisions.push(finding(`Architecture choice: ${s.architecture_signals[0]}.`, pickEvidence(evidence,[e=>/app\/|route\.ts|components\//i.test(e.path)],'Architecture decision evidence'), 'inferred'));
  if (s.data_signals.length) decisions.push(finding(`Data/storage choice: ${s.data_signals[0]}.`, pickEvidence(evidence,[e=>/db|prisma|schema|firebase|sql/i.test(e.path)],'Data decision evidence'), 'inferred'));
  if (decisions.length===0) decisions.push(finding('No explicit design-decision docs found; trade-offs must be inferred cautiously.', [], 'unknown'));

  const limitations: ProjectIntelligenceFinding[] = [];
  if (!s.testing_signals.length) limitations.push(finding('No automated test signals detected; correctness/regression risk is unverified.', [], 'unknown'));
  if (snapshot.tree_truncated) limitations.push(finding('Repository tree was truncated by GitHub API; analysis is bounded to scanned subset.', evidence.slice(0,1).map(e=>evRef(e,'Scan boundary evidence')), 'verified'));
  if (s.risky_claim_signals.length) limitations.push(finding(`Claims/signals requiring validation: ${s.risky_claim_signals.join(', ')}.`, pickEvidence(evidence,[e=>/readme|docs/i.test(e.path)],'Risky-claim evidence'), 'inferred'));
  if (limitations.length===0) limitations.push(finding('No major limitation detected from static scan; runtime behavior still unverified.', [], 'unknown'));

  return {
    version: 1,
    repo: { full_name: snapshot.repo.full_name, branch: snapshot.branch, commit_sha: snapshot.commit_sha, html_url: snapshot.repo.html_url },
    analyzed_at: snapshot.analyzed_at,
    purpose, users,
    stack: { languages: s.languages, frameworks: s.frameworks, dependencies: s.dependencies, build_tools: s.scripts, findings: stackFindings },
    architecture: { frontend, backend, modules, overview: architectureOverview },
    apis_integrations: { items: apiItems },
    data_flow: { schema: schemaFinding, entities: entities.length?entities:[finding('No entity/model names detected.', [], 'unknown')], state_management: stateManagement },
    auth_security: { auth: authFinding, sensitive_areas: sensitive },
    core_logic: { algorithms: algorithms.length?algorithms:[finding('No obvious algorithmic hotspots detected by static name heuristics.', [], 'unknown')], workflows: workflows.length?workflows:[finding('No workflow handlers detected in scanned subset.', [], 'unknown')] },
    quality: { testing: testingFinding, error_handling: errorHandling, edge_cases: edgeCases },
    deployment: { config: deploymentFinding, observability },
    decisions_tradeoffs: decisions,
    limitations_improvements: limitations,
    evidence_index: allEvidence.slice(0, MAX_EVIDENCE),
    tree_truncated: snapshot.tree_truncated,
    files_scanned: snapshot.file_count_scanned,
  };
}
