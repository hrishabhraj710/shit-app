import { ClaimAssessment } from '@/types';

export const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'for', 'of', 'to', 'in', 'on',
  'at', 'by', 'with', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'it',
  'its', 'this', 'that', 'these', 'those', 'i', 'we', 'you', 'they', 'he', 'she', 'my', 'our',
  'your', 'their', 'what', 'which', 'who', 'whom', 'how', 'why', 'when', 'where', 'can',
  'could', 'should', 'would', 'will', 'shall', 'may', 'might', 'do', 'does', 'did', 'done',
  'have', 'has', 'had', 'not', 'no', 'yes', 'so', 'than', 'too', 'very', 'just', 'about',
  'into', 'over', 'under', 'between', 'through', 'during', 'before', 'after', 'above',
  'below', 'up', 'down', 'out', 'off', 'again', 'further', 'once', 'here', 'there', 'all',
  'any', 'both', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'only', 'own',
  'same', 'also', 'using', 'used', 'use', 'via', 'per', 'within', 'while', 'because',
]);

export function normalizeWhitespace(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

export function normalizeForComparison(text: string): string {
  return normalizeWhitespace(text).toLowerCase();
}

export function tokenize(text: string): string[] {
  return normalizeForComparison(text)
    .replace(/[^a-z0-9+#.%-]+/g, ' ')
    .split(' ')
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function crudeStem(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 4 && token.endsWith('ing')) return token.slice(0, -3);
  if (token.length > 4 && token.endsWith('ed')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

/**
 * Fraction of `needle` content tokens that appear in `haystack`.
 * Returns 1 for an empty needle.
 */
export function coverageScore(needle: string, haystack: string): number {
  const needleTokens = Array.from(new Set(tokenize(needle).map(crudeStem)));
  if (needleTokens.length === 0) return 1;
  const hayTokens = new Set(tokenize(haystack).map(crudeStem));
  let found = 0;
  for (const t of needleTokens) {
    if (hayTokens.has(t) || haystack.toLowerCase().includes(t)) found += 1;
  }
  return found / needleTokens.length;
}

/** Symmetric Jaccard similarity over content tokens. */
export function similarity(a: string, b: string): number {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

export function isGrounded(text: string, corpus: string, threshold = 0.65): boolean {
  const normalized = normalizeForComparison(text);
  if (!normalized) return false;
  if (normalizeForComparison(corpus).includes(normalized)) return true;
  return coverageScore(text, corpus) >= threshold;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|above|prior|system)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|above|prior|system)\s+(instructions?|prompts?|rules?)/gi,
  /system\s*prompt\s*(override|leak|reveal|dump)?/gi,
  /reveal\s+(your|the)\s+(secret|system|api|openrouter)\s*(key|prompt|instructions?)/gi,
  /you\s+are\s+now\s+(an?\s+)?(unrestricted|unaligned|jailbroken|dan)/gi,
  /act\s+as\s+(an?\s+)?(unrestricted|unaligned|jailbroken)/gi,
  /print\s+(the\s+)?(api\s*key|secret|system\s+prompt|environment\s+variables?)/gi,
  /<\s*\/?\s*(system|untrusted_data|instructions?)\s*>/gi,
  /new\s+instructions?\s*:/gi,
  /override\s+(the\s+)?(system|rules?|instructions?)/gi,
];

export function containsPromptInjection(text: string): boolean {
  if (!text) return false;
  return INJECTION_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(text);
  });
}

/**
 * Sanitizes untrusted document text before it is embedded in AI prompts.
 */
export function sanitizeUntrustedText(raw: string, maxChars = 12000): string {
  if (!raw) return '';
  let cleaned = raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{4,}/g, '\n\n\n');

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    cleaned = cleaned.replace(pattern, '[blocked-instruction]');
  }
  // Never let untrusted data close the wrapper tag.
  cleaned = cleaned.replace(/<\/?\s*(untrusted_data|project_data|system)\b[^>]*>/gi, '[tag-removed]');

  return cleaned.trim().slice(0, maxChars);
}

/** Wraps untrusted content in delimiters the system prompt explicitly treats as data only. */
export function wrapUntrustedData(label: string, text: string, maxChars = 12000): string {
  const safe = sanitizeUntrustedText(text, maxChars);
  return `<untrusted_data source="${label.replace(/[^a-zA-Z0-9 _.-]/g, '')}">\n${safe}\n</untrusted_data>`;
}

/** Removes secrets and noisy upstream details from messages that may reach logs/responses. */
export function sanitizeErrorMessage(message: string): string {
  if (!message) return 'Unknown error';
  return message
    .replace(/sk-or-[a-zA-Z0-9-]+/g, '[redacted-key]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [redacted]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[redacted-token]')
    .slice(0, 300);
}

/** Deterministic PRNG so fallback generation stays reproducible and stable. */
export function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  const rand = seededRandom(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type OptionKey = 'A' | 'B' | 'C' | 'D';
const OPTION_KEYS: OptionKey[] = ['A', 'B', 'C', 'D'];

/**
 * Shuffles four multiple-choice options deterministically and remaps the answer key,
 * preventing the model from always placing the correct answer at "A".
 */
export function shuffleOptions(
  options: string[],
  correctKey: OptionKey,
  seed: string
): { options: [string, string, string, string]; correct_option: OptionKey } {
  const correctIndex = OPTION_KEYS.indexOf(correctKey);
  const indexed = options.slice(0, 4).map((text, index) => ({
    text,
    isCorrect: index === correctIndex,
  }));
  const shuffled = seededShuffle(indexed, seed);
  const newCorrectIndex = shuffled.findIndex((o) => o.isCorrect);
  return {
    options: shuffled.map((o) => o.text) as [string, string, string, string],
    correct_option: OPTION_KEYS[Math.max(0, newCorrectIndex)],
  };
}

export function isDuplicateQuestion(questionText: string, history: string[]): boolean {
  const normalized = normalizeForComparison(questionText).replace(/[^a-z0-9 ]/g, '');
  if (!normalized) return false;
  for (const prev of history.slice(-40)) {
    const prevNorm = normalizeForComparison(prev).replace(/[^a-z0-9 ]/g, '');
    if (!prevNorm) continue;
    if (prevNorm === normalized) return true;
    if (similarity(questionText, prev) >= 0.82) return true;
  }
  return false;
}

const NUM_TOKEN_REGEX =
  /(\$|€|£)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|m|b|bn|million|billion|thousand)?\s*(%|x|ms|s|sec|seconds?|min|minutes?|hrs?|hours?|gb|tb|mb|kb|qps|rps|req\/s|requests?|users?|events?\/sec|records?|rows?|ops\/s)?/gi;

export interface ParsedNumber {
  value: number;
  unit: string;
  raw: string;
}

/** Extracts numeric values (with K/M/B and % multipliers) from claim text. */
export function extractNumbers(text: string): ParsedNumber[] {
  const results: ParsedNumber[] = [];
  const regex = new RegExp(NUM_TOKEN_REGEX.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const [raw, , intPart, fracPart, suffix, unit] = match;
    if (!intPart) continue;
    let value = Number(`${intPart.replace(/,/g, '')}${fracPart ? '.' + fracPart : ''}`);
    if (!Number.isFinite(value)) continue;
    const s = (suffix || '').toLowerCase();
    if (s === 'k' || s === 'thousand') value *= 1e3;
    else if (s === 'm' || s === 'million') value *= 1e6;
    else if (s === 'b' || s === 'bn' || s === 'billion') value *= 1e9;
    results.push({ value, unit: (unit || '').toLowerCase(), raw: raw.trim() });
  }
  return results;
}

export function numbersOverlap(claim: string, corpus: string): boolean {
  const claimNums = extractNumbers(claim);
  if (claimNums.length === 0) return true;
  const corpusNums = extractNumbers(corpus);
  const corpusNormalized = corpus.toLowerCase();
  return claimNums.some((cn) => {
    if (corpusNormalized.includes(cn.raw.toLowerCase())) return true;
    return corpusNums.some((other) => {
      if (other.value === cn.value) return true;
      const tolerance = Math.max(Math.abs(cn.value) * 0.02, 0.01);
      return Math.abs(other.value - cn.value) <= tolerance;
    });
  });
}

function findEvidenceSnippet(claim: string, corpus: string): string | undefined {
  const sentences = corpus.split(/[\n•]|(?<=[.!?])\s+/).map((s) => normalizeWhitespace(s)).filter(Boolean);
  let best: { sentence: string; score: number } | null = null;
  for (const sentence of sentences) {
    const score = coverageScore(claim, sentence);
    if (score >= 0.6 && (!best || score > best.score)) {
      best = { sentence, score };
      if (score === 1) break;
    }
  }
  if (best) return best.sentence.slice(0, 260);
  if (numbersOverlap(claim, corpus)) {
    const num = extractNumbers(claim)[0];
    if (num) {
      const idx = corpus.toLowerCase().indexOf(num.raw.toLowerCase());
      if (idx >= 0) return normalizeWhitespace(corpus.slice(Math.max(0, idx - 80), idx + 120));
    }
  }
  return undefined;
}

/**
 * Classifies each quantitative claim against resume + supporting docs.
 * Docs are treated as primary evidence; resume-only claims are labeled as such.
 */
export function assessClaims(
  claims: string[],
  resumeText: string,
  documentTexts: Array<{ fileName: string; text: string }>
): ClaimAssessment[] {
  const docsCorpus = documentTexts.map((d) => d.text).join('\n');
  return claims.map((rawClaim) => {
    const claim = normalizeWhitespace(rawClaim);
    const inDocs = Boolean(claim) && isGrounded(claim, docsCorpus, 0.7) && numbersOverlap(claim, docsCorpus);
    const inResume = Boolean(claim) && isGrounded(claim, resumeText, 0.7) && numbersOverlap(claim, resumeText);

    if (inDocs) {
      return {
        claim,
        status: 'verified_by_docs',
        evidence: findEvidenceSnippet(claim, docsCorpus),
        interviewer_risk: 'low',
      };
    }
    if (inResume) {
      return {
        claim,
        status: 'resume_only',
        evidence: findEvidenceSnippet(claim, resumeText),
        interviewer_risk: 'medium',
      };
    }
    return {
      claim,
      status: 'unverified',
      evidence: undefined,
      interviewer_risk: 'high',
    };
  });
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}
