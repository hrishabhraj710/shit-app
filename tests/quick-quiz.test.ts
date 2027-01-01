import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import {
  analyze,
  transition,
  replaceSource,
  describe,
  Conflict,
  type RecordBook,
  type Command,
} from '@/lib/quiz/engine';
import { topics, checkBatch, reserve, references } from '@/lib/quiz/bank';
import { choiceKey } from '@/lib/quiz/quality';

const start = { op: 'start', revision: '', previous: null, practice: false } as const;
it('opens at moderate difficulty, repairs a gap and advances after consistent success', () => {
  const b: RecordBook = {};
  transition(b, { ...start, topic: 'SQL' });
  expect(b.current!.pool[0].level).toBe(2);
  const good = structuredClone(b);
  transition(b, answer(b, false));
  expect(b.current!.pool[1].slot).toBe('null.test');
  transition(good, answer(good));
  expect(good.current!.pool[1].level).toBe(2);
  transition(good, answer(good));
  expect(good.current!.pool[2].level).toBe(3);
});
function answer(b: RecordBook, ok = true) {
  const a = b.current!,
    version = a.answers.length,
    q = a.pool[version];
  return {
    op: 'answer',
    attempt: a.id,
    submission: randomUUID(),
    version,
    question: q.id,
    option: q.choices.find((c) => (c.id === q.key) === ok)!.id,
  } as const;
}
it('reserves complete reviewed plans without any provider, even if fetch would stall', () => {
  const fake = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fake);
  try {
    for (const topic of topics) {
      for (let n = 0; n < 100; n++) {
        const b: RecordBook = {};
        transition(b, { ...start, topic });
        const a = b.current!;
        expect(a.pool.length).toBe(topic === 'SQL' ? 10 : topic === 'Python' ? 6 : 3);
        const refs = references(topic);
        expect(new Set(a.pool.map((q) => q.task)).size).toBe(a.pool.length);
        for (let i = 0; i < a.pool.length; i++) {
          const q = a.pool[i];
          expect(q.choices.find((c) => c.id === q.key)?.text).toBe(
            refs.find((r) => r.slot === q.slot)?.choices[0].text,
          );
          const cmd = answer(b, i > 0);
          transition(b, cmd);
          transition(b, cmd);
          expect(a.answers.length).toBe(i + 1);
        }
        expect(transition(b, { op: 'resume', attempt: a.id })).toMatchObject({
          quiz: { score: a.pool.length - 1 },
        });
      }
    }
    expect(fake).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps a valid sibling; blocks bad keys, extra fields, duplicate IDs, paraphrases and wrong rationales', () => {
  const refs = references('SQL');
  const [a, b] = refs.map(({ slot, choices, key, reason, stem }) => ({ slot, choices, key, reason, stem }));
  const result = checkBatch(
    [
      a,
      { ...b, key: '2' },
      { ...b, key: undefined },
      { ...b, reason: 'False.' },
      { ...b, extra: true },
      { ...b, choices: [b.choices[0], ...b.choices.slice(0, 3)] },
      { ...b, stem: 'Which join shows every customer without a sale?' },
      b,
    ],
    refs,
  );
  expect(result.accepted).toHaveLength(2);
  expect(result.rejected).toHaveLength(6);
  expect(choiceKey('1 second')).toEqual(choiceKey('1000 ms'));
  expect(choiceKey('-5%')).not.toEqual(choiceKey('5%'));
  expect(choiceKey('Foo')).not.toEqual(choiceKey('foo'));
  expect(choiceKey('LEFT OUTER JOIN')).toEqual(choiceKey('left join'));
});

it('offers exact counts, detects explicit matches, and keeps scenarios conditional', () => {
  for (const [text, topic] of [
    ['mechanical engineering', 'Mechanical'],
    ['product manager', 'Product'],
    ['financial analysis', 'Finance'],
    ['Marketing', 'Marketing'],
    ['data analyst', 'Analytics'],
    ['Python3', 'Python'],
  ]) {
    const b: RecordBook = {};
    expect(replaceSource(b, analyze(text, '1'), null, false)).toMatchObject({
      offer: { count: topic === 'Python' ? 6 : 3, topic },
    });
    expect(b.current).toBeUndefined();
  }
  expect(analyze('Student. No SQL experience.', 'a').skills).toEqual([]);
  expect(reserve('SQL', true).filter((q) => q.evidence)).toHaveLength(2);
  expect(reserve('SQL', false).some((q) => q.evidence)).toBe(false);
});

it('rejects stale answers, key probes, other owners and stale sources, preserving resume order', () => {
  const b: RecordBook = {};
  const first = replaceSource(b, analyze('SQL', '1'), null, false);
  expect(JSON.stringify(first)).not.toMatch(/"key"|"reason"|"task"|"slot"|"evidence"/);
  const cmd = answer(b);
  expect(() => transition({}, cmd)).toThrow(Conflict);
  expect(() => transition(b, { ...cmd, option: randomUUID() })).toThrow(Conflict);
  const ack = transition(b, cmd);
  expect(transition(JSON.parse(JSON.stringify(b)), cmd)).toEqual(ack);
  expect(() => transition(b, { ...cmd, submission: randomUUID() })).toThrow(Conflict);
  expect(() => transition(b, { ...cmd, option: null })).toThrow(Conflict);
  expect(describe(b).menu[0].count).toBe(8);
  replaceSource(b, analyze('SQL', '2'), cmd.attempt, false);
  expect(() => transition(b, cmd)).toThrow(Conflict);
  expect(() => transition(b, { ...start, revision: '1', previous: b.current!.id } as Command)).toThrow(
    Conflict,
  );
});
