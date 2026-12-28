import type { GitHubRepoSnapshot } from '@/types';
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

function significantTokens(text: string): string[] {
  return normalizeForComparison(text)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

/**
 * Deterministic, source-grounded resume ↔ GitHub cross-validation.
 * Every status is backed only by evidence actually extracted from the selected repository;
 * absent evidence never becomes a fabricated confirmation.
 */
export function crossValidateResumeAgainstGitHub(
  claims: string[],
  snapshot: GitHubRepoSnapshot
): CrossValidationItem[] {
  const uniqueClaims = Array.from(new Set(claims.map((c) => (c || '').trim()).filter(Boolean))).slice(0, 20);
  if (uniqueClaims.length === 0) return [];

  const evidenceItems = [
    ...snapshot.evidence.map((e) => ({ path: e.path, text: `${e.path} ${e.excerpt}` })),
    ...snapshot.summary.languages.map((l) => ({ path: 'repository summary', text: l })),
    ...snapshot.summary.frameworks.map((f) => ({ path: 'repository summary', text: f })),
    ...snapshot.summary.dependencies.map((d) => ({ path: 'repository summary', text: d })),
    ...snapshot.summary.architecture_signals.map((s) => ({ path: 'architecture signals', text: s })),
    ...snapshot.summary.api_signals.map((s) => ({ path: 'api signals', text: s })),
    ...snapshot.summary.data_signals.map((s) => ({ path: 'data signals', text: s })),
    ...snapshot.summary.auth_signals.map((s) => ({ path: 'auth signals', text: s })),
    ...snapshot.summary.testing_signals.map((s) => ({ path: 'testing signals', text: s })),
    ...snapshot.summary.infra_signals.map((s) => ({ path: 'infra signals', text: s })),
    ...snapshot.concepts.map((c) => ({ path: 'inferred concepts', text: `${c.concept} ${c.why}` })),
  ];
  const joinedEvidence = evidenceItems.map((e) => e.text.toLowerCase()).join('\n');
  const results: CrossValidationItem[] = [];

  for (const claim of uniqueClaims) {
    const tokens = significantTokens(claim);
    const numbers = extractNumbers(claim).filter((n) => n.value > 4 || n.unit);
    const matchedPaths = new Set<string>();
    let matchedTokenCount = 0;

    for (const token of new Set(tokens)) {
      const tokenRx = new RegExp(`\\b${token}\\b`, 'i');
      const found = evidenceItems.find((e) => tokenRx.test(e.text));
      if (found) {
        matchedTokenCount++;
        if (found.path !== 'repository summary' && found.path !== 'inferred concepts' && !found.path.endsWith(' signals')) {
          matchedPaths.add(found.path);
        }
      }
    }
    const coverage = tokens.length > 0 ? matchedTokenCount / new Set(tokens).size : 0;
    const unsupportedNumbers = numbers.filter((n) => !joinedEvidence.includes(n.value.toLocaleString()) && !joinedEvidence.includes(String(n.value)) && !joinedEvidence.includes(n.raw.toLowerCase()));
    const evidencePaths = Array.from(matchedPaths).slice(0, 4);

    let status: CrossValidationStatus;
    let reason: string;
    if (unsupportedNumbers.length > 0) {
      status = 'requires_clarification';
      reason = `Quantitative detail (${unsupportedNumbers.map((n) => n.raw).join(', ')}) is not evidenced in the analyzed repository; be ready to explain where it comes from.`;
    } else if (coverage >= 0.6 && evidencePaths.length > 0) {
      status = 'verified';
      reason = `Corroborated by ${evidencePaths.length} source ${evidencePaths.length === 1 ? 'file' : 'files'} in the scanned repository.`;
    } else if (coverage >= 0.3) {
      status = 'partially_supported';
      reason = evidencePaths.length > 0
        ? 'Some technical terms appear in repository evidence, but the complete claim is not established by the scanned files.'
        : 'Partially matches repository concepts; direct source evidence was not found in the bounded scan.';
    } else if (VAGUE_QUALIFIERS.test(claim) || numbers.length > 0) {
      status = 'requires_clarification';
      reason = 'Contains a qualitative or performance-oriented claim that needs concrete metrics or implementation details to defend.';
    } else {
      status = 'unverified';
      reason = 'No matching evidence was found in the analyzed repository. If this work exists elsewhere, clarify the source.';
    }

    results.push({ claim, status, evidence_paths: evidencePaths, reason });
  }

  return results;
}
