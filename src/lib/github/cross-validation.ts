import type { ClaimVerificationRecord, GitHubEvidence, GitHubRepoSnapshot, ProjectIntelligenceEvidenceRef } from '@/types';
import { extractNumbers, normalizeForComparison, STOPWORDS } from '@/lib/ai/guardrails';

export type CrossValidationStatus =
  | 'verified'
  | 'partially_supported'
  | 'unverified'
  | 'requires_clarification';

export interface CrossValidationItem {
  claim: string;
  status: CrossValidationStatus;
  evidence_paths: string[];
  reason: string;
}

const VAGUE_QUALIFIERS = /\b(fast|scalable|secure|optimized|seamless|robust|enterprise[- ]grade|high[- ]performance|production[- ]ready|real[- ]time|99\.9%|millions?|thousands?)\b/i;
const VAGUE_WORDS = new Set(['fast', 'scalable', 'secure', 'optimized', 'seamless', 'robust', 'enterprise', 'high', 'performance', 'production', 'ready', 'real', 'time', 'grade', 'millions', 'thousands', 'million', 'thousand']);
const ACTION_VERBS = new Set([
  'built', 'build', 'led', 'lead', 'developed', 'develop', 'created', 'create', 'designed', 'design',
  'implemented', 'implement', 'shipped', 'ship', 'architected', 'architect', 'engineered', 'engineer',
  'made', 'make', 'wrote', 'write', 'owned', 'own', 'scaled', 'scale', 'delivered', 'deliver',
  'spearheaded', 'drove', 'drive', 'launched', 'launch', 'managed', 'manage', 'improved', 'improve',
  'using', 'use', 'used', 'via', 'worked', 'work', 'responsible', 'helped', 'help',
]);

interface IndexedEvidence {
  path: string;
  text: string;
  isReadme: boolean;
  ev: GitHubEvidence | null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Light stem so `transactions` matches `transaction` and `postgres` matches `postgresql`. */
function tokenStem(token: string): string {
  let t = token.toLowerCase();
  if (t.length > 5 && t.endsWith('ies')) t = `${t.slice(0, -3)}y`;
  else if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
  return t;
}

function tokenMatchesText(token: string, textLower: string): boolean {
  const stem = tokenStem(token);
  if (!stem) return false;
  const rx = new RegExp(`\\b${escapeRegExp(stem)}`, 'i');
  if (rx.test(textLower)) return true;
  // Allow abbreviated stem in source matching longer claim token (e.g. `postgres` in code <-> `postgresql` in claim).
  if (stem.length >= 5) {
    const words = textLower.match(/[a-z0-9_]+/g) || [];
    return words.some((w) => w.length >= 5 && w.startsWith(stem.slice(0, Math.max(5, stem.length - 3))));
  }
  return false;
}

function significantTokens(text: string, opts?: { includeVague?: boolean }): string[] {
  return Array.from(new Set(
    normalizeForComparison(text)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !ACTION_VERBS.has(t) && !/^\d+$/.test(t))
      .filter((t) => opts?.includeVague || !VAGUE_WORDS.has(t))
  ));
}

function isReadmePath(path: string): boolean {
  return /(^|\/)(readme(\.|$)|docs?\/)|\.(mdx?|rst|txt|adoc)$/i.test(path);
}

function evidenceFor(snapshot: GitHubRepoSnapshot): IndexedEvidence[] {
  const items: IndexedEvidence[] = snapshot.evidence.map((e) => ({
    path: e.path,
    text: e.excerpt.replace(/^\s*(?:\/\/|#|\*).*$/gm, '').toLowerCase(),
    isReadme: e.kind === 'readme' || e.kind === 'doc' || isReadmePath(e.path),
    ev: e,
  }));
  const pushSummary = (label: string, values: string[]) => {
    for (const v of values || []) items.push({ path: label, text: v.toLowerCase(), isReadme: true, ev: null });
  };
  pushSummary('summary:languages', snapshot.summary.languages);
  pushSummary('summary:frameworks', snapshot.summary.frameworks);
  pushSummary('summary:dependencies', snapshot.summary.dependencies);
  pushSummary('summary:architecture_signals', snapshot.summary.architecture_signals);
  pushSummary('summary:api_signals', snapshot.summary.api_signals);
  pushSummary('summary:data_signals', snapshot.summary.data_signals);
  pushSummary('summary:auth_signals', snapshot.summary.auth_signals);
  pushSummary('summary:testing_signals', snapshot.summary.testing_signals);
  pushSummary('summary:infra_signals', snapshot.summary.infra_signals);
  for (const c of snapshot.concepts) {
    items.push({ path: 'summary:concepts', text: `${c.concept} ${c.why}`.toLowerCase(), isReadme: true, ev: null });
  }
  return items;
}

/**
 * Deterministic, source-grounded resume <-> GitHub cross-validation.
 * Every status is backed only by evidence actually extracted from the selected repository;
 * absence of evidence is never treated as proof that a claim is false.
 */
export function crossValidateResumeAgainstGitHub(
  claims: string[],
  snapshot: GitHubRepoSnapshot
): CrossValidationItem[] {
  const uniqueClaims = Array.from(new Set((claims || []).map((c) => (c || '').trim()).filter(Boolean))).slice(0, 20);
  if (uniqueClaims.length === 0) return [];

  const evidenceItems = evidenceFor(snapshot);
  const nonReadmeFiles = evidenceItems.filter((e) => e.ev && !e.isReadme);

  const results: CrossValidationItem[] = [];
  for (const claim of uniqueClaims) {
    const rawTokens = significantTokens(claim, { includeVague: true });
    const tokens = Array.from(new Set(rawTokens.map(tokenStem))).filter(Boolean);
    const uniqueRaw = Array.from(new Set(rawTokens));
    const numbers = extractNumbers(claim).filter((n) => n.value > 4 || n.unit);
    const vague = VAGUE_QUALIFIERS.test(claim);

    // Score each non-README file by distinct claim tokens it corroborates.
    const fileScores = nonReadmeFiles
      .map((item) => {
        const matched = uniqueRaw.filter((t) => tokenMatchesText(t, item.text));
        return { path: item.path, count: matched.length };
      })
      .filter((f) => f.count > 0)
      .sort((a, b) => b.count - a.count || a.path.localeCompare(b.path));

    let matchedAll = 0;
    let matchedNonReadme = 0;
    for (const token of uniqueRaw) {
      if (evidenceItems.some((e) => tokenMatchesText(token, e.text))) matchedAll++;
      if (nonReadmeFiles.some((e) => tokenMatchesText(token, e.text))) matchedNonReadme++;
    }

    const denom = uniqueRaw.length || 1;
    const coverage = uniqueRaw.length > 0 ? matchedAll / denom : 0;
    const nonReadmeCoverage = uniqueRaw.length > 0 ? matchedNonReadme / denom : 0;
    // A matching literal (e.g. a timeout) cannot establish a measured result.
    const unsupportedNumbers = numbers;

    // Prefer paths that carry multiple claim tokens; keep aligned with matched evidence.
    const primaryMinCount = tokens.length >= 4 ? 2 : 1;
    const primaryPaths = fileScores.filter((f) => f.count >= primaryMinCount).map((f) => f.path);
    const evidencePaths = Array.from(new Set((primaryPaths.length > 0 ? primaryPaths : fileScores.map((f) => f.path)))).slice(0, 4);

    const strongVerified =
      unsupportedNumbers.length === 0 &&
      uniqueRaw.length > 0 &&
      nonReadmeCoverage === 1 &&
      fileScores[0]?.count === uniqueRaw.length &&
      matchedNonReadme >= Math.min(2, uniqueRaw.length) &&
      coverage >= 0.6 &&
      evidencePaths.length > 0 &&
      !vague;

    let status: CrossValidationStatus;
    let reason: string;
    if (unsupportedNumbers.length > 0) {
      status = 'requires_clarification';
      reason = `Quantitative detail (${unsupportedNumbers.map((n) => n.raw).join(', ')}) is not evidenced in the analyzed repository; be ready to explain where it comes from and how it was measured.`;
    } else if (strongVerified) {
      status = 'verified';
      reason = `Corroborated by ${evidencePaths.length} non-documentation ${evidencePaths.length === 1 ? 'file' : 'files'} in the scanned repository.`;
    } else if (vague) {
      status = 'requires_clarification';
      reason = 'Contains a qualitative or performance-oriented claim that needs concrete metrics, baselines, and implementation mechanisms to defend.';
    } else if (coverage >= 0.3 || (uniqueRaw.length === 0 && numbers.length > 0)) {
      status = 'partially_supported';
      reason = evidencePaths.length > 0
        ? 'Some technical terms appear in non-documentation repository files, but the complete claim is not established by the scanned files. Absence of remaining evidence is not proof the claim is false.'
        : 'Partially matches repository summary signals only; direct source evidence was not found in the bounded scan. Absence of evidence is not proof the claim is false.';
    } else if (numbers.length > 0) {
      status = 'requires_clarification';
      reason = 'Contains numeric claims that could not be tied to scanned repository evidence; clarify how they were produced.';
    } else {
      status = 'unverified';
      reason = 'No matching technical evidence was found in the analyzed repository. Absence of evidence in a bounded scan is not proof the claim is false; clarify if the work lives in another repository, branch, or private module.';
    }

    results.push({ claim, status, evidence_paths: evidencePaths, reason });
  }

  return results;
}

export function buildClaimVerificationRecords(claims: string[], snapshot: GitHubRepoSnapshot): ClaimVerificationRecord[] {
  const base = crossValidateResumeAgainstGitHub(claims, snapshot);
  return base.map((item, i) => {
    const tokens = significantTokens(item.claim, { includeVague: true });
    const scored = (snapshot.evidence || [])
      .map((ev) => {
        const hay = ev.excerpt.replace(/^\s*(?:\/\/|#|\*).*$/gm, '').toLowerCase();
        const isDoc = ev.kind === 'readme' || ev.kind === 'doc' || isReadmePath(ev.path);
        const hits = tokens.filter((t) => tokenMatchesText(t, hay)).length;
        return { ev, hits, isDoc, score: hits * (isDoc ? 0.5 : 1) };
      })
      .filter((s) => s.hits > 0)
      .sort((a, b) => b.score - a.score || (a.isDoc === b.isDoc ? 0 : a.isDoc ? 1 : -1));

    const topScore = scored[0]?.score || 0;
    const matched = scored
      .filter((s) => (item.status === 'verified' ? !s.isDoc && s.hits >= (tokens.length >= 4 ? 2 : 1) : s.score >= Math.max(1, topScore * 0.4)))
      .slice(0, 3);

    const evidence: ProjectIntelligenceEvidenceRef[] = matched.map(({ ev }) => ({
      repo: ev.repo_full_name || snapshot.repo.full_name,
      branch: ev.branch || snapshot.branch,
      commit_sha: ev.commit_sha || snapshot.commit_sha,
      path: ev.path,
      start_line: ev.start_line,
      end_line: ev.end_line,
      excerpt: ev.excerpt.slice(0, 260),
      why: `Matched ${tokens.length > 0 ? 'claim terms' : 'claim'} in scanned evidence from ${ev.path}`,
    }));
    const evidencePaths = Array.from(new Set(evidence.map((e) => e.path)));

    const clarification = item.status === 'verified'
      ? 'No clarification needed; be ready to explain implementation details and trade-offs in the cited files.'
      : item.status === 'partially_supported'
        ? 'Clarify which part you personally implemented, which module/file shows it, and which parts came from teammates or libraries.'
        : item.status === 'unverified'
          ? 'Provide context: is this in another repository, branch, or commit, or described at a higher level than the code shows? (Absence of evidence is not proof of falsehood.)'
          : 'Provide the metric source, measurement method, baseline, workload conditions, and where this evidence lives.';

    return {
      id: `cv_${i}_${(snapshot.commit_sha || 'unknown').slice(0, 7)}`,
      claim: item.claim,
      status: item.status,
      assessment: item.status === 'verified'
        ? 'Supported by repository evidence'
        : item.status === 'partially_supported'
          ? 'Partially supported by repository evidence'
          : item.status === 'unverified'
            ? 'Not evidenced in scanned repository (absence of evidence is not proof false)'
            : 'Needs clarification / evidence',
      supporting_file_paths: evidencePaths,
      evidence,
      explanation: item.reason,
      clarification_prompt: clarification,
      original_claim: item.claim,
    };
  });
}
