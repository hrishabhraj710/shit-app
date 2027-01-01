// Retain signs, case-sensitive identifiers and operators. Fold only known synonyms.
export function choiceKey(raw: string) {
  const s = raw.normalize('NFC').trim().replace(/\s+/g, ' ').replace(/^−/, '-');
  const q = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(%|ms|s|sec|seconds?|minutes?|min|kg|g|cm|m)?$/.exec(s);
  if (q) {
    const units: Record<string, [string, number]> = {
      '%': ['', 0.01],
      ms: ['s', 0.001],
      s: ['s', 1],
      sec: ['s', 1],
      second: ['s', 1],
      seconds: ['s', 1],
      min: ['s', 60],
      minute: ['s', 60],
      minutes: ['s', 60],
      kg: ['g', 1000],
      g: ['g', 1],
      cm: ['m', 0.01],
      m: ['m', 1],
    };
    const [unit, scale] = units[q[2]] ?? ['', 1];
    return `${Number((Number(q[1]) * scale).toPrecision(14))}:${unit}`;
  }
  if (/^(left|right|full)( outer)? join$/i.test(s)) return s.toLowerCase().replace(' outer', '');
  if (/^(mean|arithmetic mean|average)$/i.test(s)) return 'mean';
  if (/^(increase|raise|grow)$/i.test(s)) return 'increase';
  return s;
}

export function distinctChoices(options: string[]) {
  return (
    options.length === 4 && options.every((o) => !!o.trim()) && new Set(options.map(choiceKey)).size === 4
  );
}

export function reasoning(stem: string) {
  if (
    /\bjoin\b/i.test(stem) &&
    /\b(all|every|preserv\w*|retain\w*)\b/i.test(stem) &&
    /\b(no|without|unmatched|missing)\b/i.test(stem) &&
    !/\bboth\b/i.test(stem)
  )
    return 'join.keep-left';
  if (/\b(unique|distinct)\b/i.test(stem) && /\b(counts?|how many)\b/i.test(stem))
    return 'aggregate.distinct';
}
