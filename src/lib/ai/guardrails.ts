import { ClaimAssessment } from '@/types';
import { redactRepoText } from '../redact';
import { reasoning } from '../quiz/quality';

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
  const setA = new Set(tokenize(a.replace(/[-–—]/g, ' ')));
  const setB = new Set(tokenize(b.replace(/[-–—]/g, ' ')));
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
  let cleaned = redactRepoText(raw)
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
  const compact = (s: string) => normalizeForComparison(s).replace(/[-–—]/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  const normalized = compact(questionText);
  const task = reasoning(questionText);
  if (!normalized) return false;
  for (const prev of history.slice(-60)) {
    if (task && task === reasoning(prev)) return true;
    const prevNorm = compact(prev);
    if (!prevNorm) continue;
    if (prevNorm === normalized) return true;
    if (similarity(questionText, prev) >= 0.78) return true;
  }
  return false;
}

/** Common technical vocabulary allowed in clearly labelled conceptual assessments. */
export const GENERAL_TECH_TERMS = new Set([
  'api', 'apis', 'rest', 'restful', 'graphql', 'http', 'https', 'tcp', 'udp', 'tls', 'ssl',
  'sql', 'nosql', 'json', 'yaml', 'xml', 'oauth', 'jwt', 'uuid', 'ci', 'cd', 'git', 'linux',
  'docker', 'kubernetes', 'k8s', 'redis', 'postgres', 'postgresql', 'mysql', 'mongodb',
  'python', 'java', 'javascript', 'typescript', 'react', 'next', 'nextjs', 'node', 'nodejs',
  'aws', 'gcp', 'azure', 's3', 'lambda', 'kafka', 'rabbitmq', 'grpc', 'websocket', 'websockets',
  'cache', 'caching', 'index', 'indexing', 'queue', 'queues', 'sharding', 'replication',
  'latency', 'throughput', 'idempotency', 'idempotent', 'consistency', 'eventual', 'atomic',
  'transaction', 'transactions', 'migration', 'migrations', 'middleware', 'webhook', 'webhooks',
  'authentication', 'authorization', 'encryption', 'hash', 'hashing', 'rate', 'limiting',
  'microservices', 'monolith', 'serverless', 'containers', 'container', 'orchestration',
  'load', 'balancer', 'balancing', 'retry', 'retries', 'backoff', 'timeout', 'circuit',
  'breaker', 'monitoring', 'observability', 'logging', 'metrics', 'testing', 'unit',
  'integration', 'e2e', 'ci/cd', 'memory', 'cpu', 'disk', 'network', 'database', 'databases',
  'schema', 'schemas', 'query', 'queries', 'optimizer', 'mutex', 'lock', 'locks', 'deadlock',
  'concurrency', 'parallelism', 'async', 'synchronous', 'garbage', 'collection', 'compiler',
  'runtime', 'browser', 'server', 'client', 'cdn', 'dns', 'proxy', 'reverse', 'tls',
  'o(n)', 'o(log', 'big', 'complexity', 'algorithm', 'algorithms', 'data', 'structure',
  'structures', 'stack', 'heap', 'tree', 'graph', 'hashmap', 'array', 'linked', 'list',
  'design', 'pattern', 'patterns', 'solid', 'dry', 'refactoring', 'dependency', 'injection',
  'system', 'architecture', 'scalability', 'availability', 'durability', 'partition', 'partitions',
  'consensus', 'raft', 'paxos', 'cap', 'acid', 'base', 'etag', 'cache-control', 'cors', 'csrf',
  'xss', 'sql injection', 'ssrf', 'jwt', 'token', 'tokens', 'session', 'sessions', 'cookie',
  'cookies', 'csp', 'saml', 'oidc', 'openid', 'sso', 'mtls', 'ssh', 'vpn', 'cdn', 'cdn',
]);

const PROPER_NOUN_STOP = new Set([
  'What', 'Which', 'How', 'Why', 'When', 'Where', 'Who', 'Given', 'Consider', 'Your', 'You',
  'The', 'This', 'That', 'These', 'Those', 'If', 'In', 'On', 'At', 'For', 'With', 'From', 'To', 'By',
  'Of', 'As', 'Or', 'And', 'But', 'Not', 'No', 'Yes', 'All', 'Any', 'One', 'Two', 'Three', 'Four', 'Five',
  'A', 'An', 'Is', 'Are', 'Was', 'Were', 'Has', 'Have', 'Had', 'Do', 'Does', 'Did', 'Can', 'Could', 'Should',
  'Would', 'Will', 'May', 'Might', 'Must', 'It', 'Its', 'Their', 'Our', 'Each', 'Both', 'Every', 'Most',
  'Some', 'Many', 'Such', 'Here', 'There', 'Then', 'Thus', 'Since', 'Although', 'However', 'Therefore',
  'First', 'Second', 'Third', 'Finally', 'Unlike', 'Using', 'Based', 'According', 'Compared', 'Instead',
  'Rather', 'Also', 'Additionally', 'Moreover', 'After', 'Before', 'During', 'Under', 'Over', 'Between',
  'While', 'Because', 'Suppose', 'Assume', 'Explain', 'Describe', 'Identify', 'Compare', 'State',
  'Connect', 'Name', 'Give', 'Provide', 'Discuss', 'Justify', 'Outline', 'List', 'Define', 'Show',
  'Calculate', 'Compute', 'Evaluate', 'Interpret', 'Apply', 'Select', 'Use', 'Derive', 'Relate',
  'Link', 'Trace', 'Summarize', 'Summarise', 'Demonstrate', 'Illustrate', 'Argue', 'Defend', 'Contrast',
  'Part', 'Step', 'Level', 'Option', 'Answer', 'True', 'False', 'Note', 'Example', 'Case',
  'Scenario', 'System', 'Design', 'API', 'APIs', 'HTTP', 'HTTPS', 'REST', 'SQL', 'JSON', 'YAML',
  'OAuth', 'JWT', 'UUID', 'TCP', 'TLS', 'SSL', 'DNS', 'CDN', 'CI', 'CD', 'AWS', 'GCP', 'S3',
  'Docker', 'Kubernetes', 'Redis', 'PostgreSQL', 'MySQL', 'MongoDB', 'Python', 'Java',
  'JavaScript', 'TypeScript', 'React', 'Next', 'Node', 'Git', 'Linux', 'Kafka', 'GraphQL',
  'ACID', 'CAP', 'SOLID', 'DRY', 'HTML', 'CSS', 'URL', 'URI', 'SDK', 'CLI', 'CPU', 'RAM',
  'I/O', 'CRUD', 'ETag', 'CORS', 'CSRF', 'XSS', 'SSRF', 'SSO', 'OIDC', 'SAML', 'gRPC',
]);

/** Normalizes loosely typed document_excerpts (including legacy/eval string entries) without throwing. */
export function normalizeDocumentExcerpts(
  raw: unknown
): Array<{ file_name: string; excerpt: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ file_name: string; excerpt: string }> = [];
  raw.forEach((entry, index) => {
    if (typeof entry === 'string') {
      const excerpt = entry.trim();
      if (excerpt) out.push({ file_name: `document-${index + 1}.txt`, excerpt });
      return;
    }
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const rawExcerpt = typeof obj.excerpt === 'string' ? obj.excerpt : typeof obj.content === 'string' ? obj.content : '';
    const excerpt = rawExcerpt.trim();
    if (!excerpt) return;
    const rawName = typeof obj.file_name === 'string' ? obj.file_name : typeof obj.name === 'string' ? obj.name : '';
    out.push({ file_name: rawName.trim() || `document-${index + 1}.txt`, excerpt });
  });
  return out;
}

/** Common capitalized option/sentence vocabulary that is not a named entity or product. */
const GENERIC_CAPITALIZED_WORDS = new Set([
  'read', 'examine', 'recognize', 'distinguish', 'committed', 'repeatable', 'evaluate', 'determine',
  'choose', 'select', 'predict', 'analyze', 'analyse', 'explain', 'describe', 'identify', 'compare',
  'contrast', 'justify', 'propose', 'recommend', 'outline', 'summarize', 'summarise', 'simulate',
  'check', 'validate', 'test', 'run', 'execute', 'process', 'handle', 'store', 'persist', 'commit',
  'rollback', 'revert', 'retry', 'pause', 'wait', 'ensure', 'avoid', 'prevent', 'allow', 'require',
  'pass', 'fail', 'decrease', 'reduce', 'add', 'remove', 'create', 'update', 'delete', 'send',
  'throw', 'log', 'write', 'query', 'fetch', 'parse', 'reject', 'accept', 'start', 'stop', 'begin',
  'end', 'continue', 'repeat', 'finish', 'complete', 'trigger', 'invoke', 'call', 'expose', 'isolate',
  'expect', 'include', 'exclude', 'support', 'provide', 'contain', 'represent', 'reflect', 'maintain',
  'preserve', 'protect', 'confirm', 'detect', 'report', 'show', 'reveal', 'indicate', 'signal',
  'control', 'manage', 'limit', 'cap', 'bound', 'normalize', 'sanitize', 'escape', 'encode', 'decode',
  'serialize', 'deserialize', 'compress', 'cache', 'index', 'lock', 'unlock', 'abort', 'cancel',
  'resume', 'sync', 'poll', 'schedule', 'queue', 'dispatch', 'route', 'redirect', 'forward', 'proxy',
  'connect', 'disconnect', 'open', 'close', 'allocate', 'free', 'reserve', 'release', 'acquire',
  'hold', 'block', 'bypass', 'skip', 'ignore', 'deny', 'forbid', 'permit', 'grant', 'revoke',
  'authenticate', 'authorize', 'encrypt', 'decrypt', 'hash', 'sign', 'calculate', 'derive', 'estimate',
  'approximate', 'round', 'count', 'sum', 'average', 'divide', 'subtract', 'scale', 'grow', 'shrink',
  'double', 'triple', 'halve', 'fall', 'rise', 'remain', 'stay', 'keep', 'leave', 'become', 'turn',
  'make', 'build', 'construct', 'assemble', 'configure', 'instantiate', 'single', 'multiple', 'atomic',
  'concurrent', 'sequential', 'parallel', 'optional', 'required', 'present', 'absent', 'wrong',
  'right', 'secure', 'insecure', 'stale', 'fresh', 'cached', 'uncached', 'empty', 'full', 'partial',
  'incomplete', 'pending', 'active', 'inactive', 'failed', 'successful', 'previous', 'current',
  'next', 'first', 'second', 'third', 'last', 'same', 'different', 'new', 'old', 'original', 'updated',
  'modified', 'unchanged', 'unexpected', 'possible', 'impossible', 'likely', 'unlikely', 'available',
  'unavailable', 'reachable', 'unreachable', 'idempotent', 'duplicate', 'unique', 'nested', 'outer',
  'inner', 'primary', 'secondary', 'temporary', 'permanent', 'eventual', 'consistent', 'inconsistent',
  'pessimistic', 'optimistic', 'imagine', 'suppose', 'trace', 'design', 'review', 'give', 'state',
  'name', 'identify', 'force', 'verify', 'measure', 'repeat', 'submit', 'generate', 'atomically',
  'increase', 'return', 'valid', 'missing', 'expired', 'when', 'where', 'one', 'three', 'four',
  'throws', 'returns', 'creates', 'they', 'an', 'typeerror', 'javascript', 'memoize', 'initialize',
  'clear', 'before', 'short', 'long', 'high', 'low', 'only', 'never', 'always', 'none', 'both',
  'either', 'neither',
  'all', 'some', 'most', 'more', 'less', 'better', 'best', 'worse', 'worst', 'fast', 'slow',
  'direct', 'indirect', 'static', 'dynamic', 'simple', 'complex', 'internal', 'external',
  'local', 'remote', 'public', 'private', 'manual', 'automatic', 'sync', 'async', 'batch',
  'real', 'general', 'specific', 'correct', 'incorrect', 'valid', 'invalid', 'safe', 'unsafe',
  'increase', 'decrease', 'reduce', 'avoid', 'allow', 'prevent', 'ensure', 'require', 'support',
  'without', 'within', 'because', 'instead', 'however', 'therefore', 'since', 'although',
  'multiply', 'divide', 'add', 'subtract', 'calculate', 'compute', 'convert', 'round',
  'expected', 'correct', 'derivation', 'formula', 'hint', 'result', 'total', 'hence',
  'understand', 'determine', 'differentiate', 'wrap', 'occur', 'occurs', 'depend', 'depends',
  'rely', 'relies', 'mean', 'means', 'happen', 'happens', 'follow', 'follows', 'describe',
  'describes', 'ensure', 'ensures', 'prevent', 'prevents', 'require', 'requires', 'allow',
  'allows', 'include', 'includes', 'exclude', 'excludes', 'contain', 'contains', 'represent',
  'represents', 'reflect', 'reflects', 'maintain', 'maintains', 'preserve', 'preserves',
  'protect', 'protects', 'confirm', 'confirms', 'detect', 'detects', 'report', 'reports',
  'reveal', 'reveals', 'indicate', 'indicates', 'signal', 'signals', 'manage', 'manages',
  'limit', 'limits', 'normalize', 'normalizes', 'sanitize', 'sanitizes', 'encode', 'encodes',
  'decode', 'decodes', 'serialize', 'serializes', 'compress', 'compresses', 'index', 'indexes',
  'lock', 'locks', 'unlock', 'unlocks', 'abort', 'aborts', 'cancel', 'cancels', 'resume',
  'resumes', 'poll', 'polls', 'schedule', 'schedules', 'queue', 'queues', 'dispatch', 'dispatches',
  'route', 'routes', 'redirect', 'redirects', 'forward', 'forwards', 'proxy', 'proxies',
  'connect', 'connects', 'disconnect', 'disconnects', 'allocate', 'allocates', 'reserve',
  'reserves', 'release', 'releases', 'acquire', 'acquires', 'bypass', 'bypasses', 'skip', 'skips',
  'ignore', 'ignores', 'deny', 'denies', 'forbid', 'forbids', 'permit', 'permits', 'grant',
  'grants', 'revoke', 'revokes', 'authenticate', 'authenticates', 'authorize', 'authorizes',
  'encrypt', 'encrypts', 'decrypt', 'decrypts', 'hash', 'hashes', 'sign', 'signs', 'calculate',
  'calculates', 'derive', 'derives', 'estimate', 'estimates', 'approximate', 'approximates',
  'round', 'rounds', 'count', 'counts', 'sum', 'sums', 'average', 'averages', 'divide', 'divides',
  'subtract', 'subtracts', 'scale', 'scales', 'grow', 'grows', 'shrink', 'shrinks', 'double',
  'doubles', 'triple', 'triples', 'halve', 'halves', 'fall', 'falls', 'rise', 'rises', 'remain',
  'remains', 'stay', 'stays', 'keep', 'keeps', 'leave', 'leaves', 'become', 'becomes', 'turn',
  'turns', 'make', 'makes', 'build', 'builds', 'construct', 'constructs', 'assemble', 'assembles',
  'configure', 'configures', 'instantiate', 'instantiates', 'poll', 'polling', 'retry', 'retries',
  'retrying', 'rollback', 'rollbacks', 'commit', 'commits', 'committing', 'persist', 'persists',
]);

/**
 * Returns specific facts (numbers, named products/entities) appearing in generated content
 * that are absent from the user's evidence corpus. Used to block hallucinations.
 */
export function detectUnsupportedSpecifics(
  text: string,
  corpus: string,
  opts?: { isNumberAllowed?: (num: ParsedNumber) => boolean }
): string[] {
  if (!text) return [];
  const corpusLower = corpus.toLowerCase();
  const unsupported = new Set<string>();

  for (const num of extractNumbers(text)) {
    // Small structural numbers (1-4, step counts, percentages in generic definitions) are ignored.
    if (num.value <= 4 && Number.isInteger(num.value) && !num.unit) continue;
    if (!numbersOverlap(num.raw, corpus) && !(opts?.isNumberAllowed && opts.isNumberAllowed(num))) {
      unsupported.add(num.raw);
    }
  }

  const nounRegex = /\b[A-Z][A-Za-z0-9+#._-]{2,}\b/g;
  let match: RegExpExecArray | null;
  while ((match = nounRegex.exec(text)) !== null) {
    const noun = match[0];
    const lower = noun.toLowerCase().replace(/[.,;:]+$/, '');
    // All-caps acronyms (e.g. SKUs, CRUD, SLA) are domain vocabulary, not fabricated named entities.
    if (/^[A-Z0-9+#._-]+s?$/.test(noun)) continue;
    if (
      PROPER_NOUN_STOP.has(noun) ||
      GENERAL_TECH_TERMS.has(lower) ||
      STOPWORDS.has(lower) ||
      isGenericCapitalizedWord(lower)
    ) continue;
    if (corpusLower.includes(lower)) continue;
    // Ordinary sentence/option capitalization (e.g. "Examine the schema...") is not a named entity.
    // Keep flagging mixed-case names like ZapierFlow or tokens containing digits even at sentence start.
    const prefix = text.slice(0, match.index).replace(/[\s"'`(\[{\-*•>]+$/g, '');
    const sentenceInitial = prefix.length === 0 || /[.!?;:\n]$/.test(prefix);
    const nameLike = /[a-z][A-Z]|\d|[_+.#-]/.test(noun);
    if (sentenceInitial && !nameLike) continue;
    unsupported.add(noun);
  }
  return [...unsupported];
}

/**
 * Common English verbs/adjectives often capitalized at the start of a question, option
 * or rubric line. Inflection stripping handles forms like "Committed"/"Repeatable"
 * without matching invented product names such as "Snowflake" or "ZapierFlow".
 */
function isGenericCapitalizedWord(lower: string): boolean {
  if (GENERIC_CAPITALIZED_WORDS.has(lower)) return true;
  const candidates = new Set<string>();
  const add = (value: string) => { if (value.length >= 3) candidates.add(value); };
  if (lower.endsWith('s') && !lower.endsWith('ss')) add(lower.slice(0, -1));
  if (lower.endsWith('es')) add(lower.slice(0, -2));
  if (lower.endsWith('d')) add(lower.slice(0, -1));
  if (lower.endsWith('ed')) add(lower.slice(0, -2));
  if (lower.endsWith('ing')) {
    add(lower.slice(0, -3));
    add(`${lower.slice(0, -3)}e`);
  }
  if (lower.endsWith('ly')) add(lower.slice(0, -2));
  if (lower.endsWith('able') || lower.endsWith('ible')) add(lower.slice(0, -4));
  if (lower.endsWith('ment')) add(lower.slice(0, -4));
  if (lower.endsWith('tion')) add(lower.slice(0, -4));
  if (lower.endsWith('er')) add(lower.slice(0, -2));
  for (const candidate of [...candidates]) {
    const single = candidate.replace(/([a-z])\1$/, '$1');
    if (GENERIC_CAPITALIZED_WORDS.has(candidate) || GENERIC_CAPITALIZED_WORDS.has(single)) return true;
  }
  return false;
}

/** Flags MCQ prompts whose negation makes the single correct answer ambiguous. */
export function hasAmbiguousNegation(text: string): boolean {
  // Strip the provenance disclaimer label so its "(not repo-specific)" is not treated as stem negation.
  const stripped = (text || '').replace(/^\s*conceptual\s*\(\s*not\s+repo-specific\s*\)\s*:\s*/i, '');
  const lower = normalizeForComparison(stripped);
  const negations = (lower.match(/\b(not|except|least|never|false|incorrect)\b/g) || []).length;
  return negations >= 2 || (/\b(not|except)\b/.test(lower) && /\b(always|never|only|all)\b/.test(lower));
}

// Suffix multipliers require a word boundary so "m" in "ms" or "b" in "by" are never treated as million/billion.
// Single non-overlapping whitespace group avoids nested-quantifier backtracking on prose.
const NUM_TOKEN_REGEX =
  /(\$|€|£)?[ \t]*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:[ \t]*(thousand|million|billion|bn|k|m|b)\b|[ \t]*(%|req\/s|events?\/sec|ops\/s|requests?|records?|rows?|users?|milliseconds?|seconds?|minutes?|hours?|ms|sec|s|mins?|min|hrs?|hr|gb|mb|kb|tb|qps|rps|x)(?![a-zA-Z]))?/gi;

export interface ParsedNumber {
  value: number;
  unit: string;
  raw: string;
}

const NUMBER_CACHE_LIMIT = 400;
const numberParseCache = new Map<string, ParsedNumber[]>();

/** Extracts numeric values (with K/M/B and % multipliers) from claim text. Pure and memoized. */
export function extractNumbers(text: string): ParsedNumber[] {
  const cached = numberParseCache.get(text);
  if (cached) return cached;
  const results: ParsedNumber[] = [];
  const regex = new RegExp(NUM_TOKEN_REGEX.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const intPart = match[2];
    const fracPart = match[3];
    const suffix = match[4];
    const unit = match[5];
    if (!intPart) continue;
    let value = Number(`${intPart.replace(/,/g, '')}${fracPart ? '.' + fracPart : ''}`);
    if (!Number.isFinite(value)) continue;
    const s = (suffix || '').toLowerCase();
    if (s === 'k' || s === 'thousand') value *= 1e3;
    else if (s === 'm' || s === 'million') value *= 1e6;
    else if (s === 'b' || s === 'bn' || s === 'billion') value *= 1e9;
    results.push({ value, unit: (unit || '').toLowerCase(), raw: raw.trim() });
  }
  if (numberParseCache.size >= NUMBER_CACHE_LIMIT) {
    const oldest = numberParseCache.keys().next().value;
    if (oldest !== undefined) numberParseCache.delete(oldest);
  }
  numberParseCache.set(text, results);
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
