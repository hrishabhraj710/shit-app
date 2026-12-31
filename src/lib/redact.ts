/** Shared by ingestion and prompt boundaries. Preserve newlines for source links. */
export function redactRepoText(text: string): string {
  return text
    .replace(/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g,
      value => '[REDACTED_PRIVATE_KEY]' + '\n'.repeat(value.split('\n').length - 1))
    .replace(/(?:gh[pousr]_|github_pat_|AIza|sk-|gsk_|xox[baprs]-)[\w-]{12,}|AKIA[0-9A-Z]{16}/g, '[REDACTED_KEY]')
    .replace(/:\/\/[^/\s:@]+:[^@\s/]+@/g, '://[REDACTED]@')
    .replace(/\bBearer\s+[\w.~-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/(\b(?:[\w-]+[_-])?(?:password|passwd|pwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|`[^`\r\n]*`|[^\s;,}]+)/gi,
      '$1[REDACTED]');
}
