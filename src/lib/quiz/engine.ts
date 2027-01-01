import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { edition, references, reserve, topics, type Topic } from './bank';

export const parser = 1;
const matches: Record<Topic, RegExp> = {
  SQL: /\b(sql|postgresql|mysql|sqlite|t-sql)\b/i,
  Python: /\bpython(?:3)?\b/i,
  Analytics: /\b(analytics|data analysis|data analyst)\b/i,
  Finance: /\b(finance|financial analysis|accounting)\b/i,
  Product: /\bproduct (manager|management)\b/i,
  Mechanical: /\b(mechanical engineer(?:ing)?|solid mechanics)\b/i,
  Marketing: /\b(marketing|paid ads|advertising)\b/i,
};
export function analyze(text: string, revision: string) {
  const lines = text.split(/[\n.;]/).filter((l) => !/\b(no|not|without|ignore|never|unfamiliar)\b/i.test(l));
  return {
    revision,
    parser,
    skills: topics.filter((t) => lines.some((l) => matches[t].test(l))),
    dashboard: lines.some(
      (l) => matches.SQL.test(l) && /\b(built|created|developed|designed)\b.{0,80}\bdashboards?\b/i.test(l),
    ),
  };
}
const id = z.uuid();
const target = { attempt: id };
export const command = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('status') }),
  z.strictObject({ op: z.literal('resume'), ...target }),
  z.strictObject({
    op: z.literal('start'),
    topic: z.enum(topics).optional(),
    practice: z.boolean(),
    revision: z.string().max(100),
    previous: id.nullable(),
    revisionPractice: z.boolean().optional(),
  }),
  z.strictObject({
    op: z.literal('answer'),
    ...target,
    submission: id,
    version: z.int().min(0),
    question: id,
    option: id.nullable(),
  }),
  z.strictObject({
    op: z.literal('report'),
    ...target,
    question: id,
    reason: z.enum(['Duplicate', 'Incorrect key', 'Ambiguous', 'Irrelevant']),
  }),
  z.strictObject({ op: z.literal('feedback'), ...target, useful: z.boolean() }),
]);
export type Command = z.infer<typeof command>;
type Answer = Extract<Command, { op: 'answer' }>;
type Attempt = {
  id: string;
  revision: string;
  topic: Topic;
  practice: boolean;
  label: string;
  pool: ReturnType<typeof reserve>;
  answers: Answer[];
  reports: Record<string, string>;
  useful?: boolean;
};
export interface RecordBook {
  source?: ReturnType<typeof analyze>;
  current?: Attempt;
  past?: Attempt[];
  counts?: {
    started: number;
    completed: number;
    uploads: number;
    helpful: number;
    unhelpful: number;
    reports: number;
    uncovered: number;
  };
  acquisition?: string;
}
export function counters(book: RecordBook) {
  return (book.counts ??= {
    started: 0,
    completed: 0,
    uploads: 0,
    helpful: 0,
    unhelpful: 0,
    reports: 0,
    uncovered: 0,
  });
}
export class Conflict extends Error {}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Conflict('Quiz changed. Reload to see saved progress.');
}
function correct(a: Attempt, i: number) {
  return a.pool[i].key === a.answers[i].option;
}
function explanation(a: Attempt, i: number) {
  const q = a.pool[i];
  return {
    id: q.id,
    stem: q.stem,
    right: correct(a, i),
    reason: correct(a, i)
      ? q.reason
      : `${q.reason} Practice ${prerequisite[q.slot]?.split('.')[0] ?? q.slot.split('.')[0]} before the next application.`,
    answer: q.choices.find((c) => c.id === q.key)!.text,
    selected: q.choices.find((c) => c.id === a.answers[i].option)?.text ?? 'Skipped',
  };
}
function view(a: Attempt) {
  const version = a.answers.length,
    total = a.pool.length;
  const base = {
    attempt: a.id,
    total,
    version,
    topic: a.topic,
    practice: a.practice,
    label: a.label,
    reported: Object.keys(a.reports),
    useful: a.useful,
  };
  const q = a.pool[version];
  if (q)
    return {
      ...base,
      question: { id: q.id, stem: q.stem, choices: q.choices, project: !!q.evidence },
      feedback: a.practice && version ? explanation(a, version - 1) : undefined,
    };
  const review = a.answers.map((_, i) => explanation(a, i));
  const miss = review.findIndex((r) => !r.right);
  return {
    ...base,
    review,
    score: review.filter((r) => r.right).length,
    next:
      miss < 0
        ? `All items correct. ${review[0].reason} Try another topic.`
        : `Revisit ${a.pool[miss].slot.split('.')[0]}: ${review[miss].reason}`,
    gaps: a.pool.filter((_, i) => !correct(a, i)).map((q) => q.slot.replace('.', ' · ')),
  };
}
const prerequisite: Record<string, string> = {
  'counts.distinct': 'null.test',
  'sets.duplicates': 'joins.preserve',
  'windows.rank': 'sorting.ties',
  'aggregates.empty': 'null.test',
  'subqueries.unknown': 'null.test',
  'reporting.grain': 'filters.groups',
  'reporting.average': 'counts.distinct',
  'lists.copy': 'lists.alias',
  'functions.defaults': 'lists.alias',
  'iterators.consume': 'slicing.stop',
  'rates.pooled': 'rates.denominator',
  'valuation.discount': 'returns.compound',
  'moments.lever': 'units.force',
  'stress.axial': 'units.force',
  'ads.cpc': 'reach.unique',
  'ads.roas': 'ads.cpc',
  'experiments.assignment': 'retention.cohort',
};
function chooseNext(a: Attempt) {
  const n = a.answers.length;
  if (!n || n >= a.pool.length) return;
  const delta = n === 1 ? 0 : Number(correct(a, n - 1)) + Number(correct(a, n - 2)) - 1;
  const wanted = Math.min(3, Math.max(1, a.pool[n - 1].level + delta));
  const last = a.pool[n - 1].slot;
  const rank = (q: Attempt['pool'][number]) => {
    if (!correct(a, n - 1) && prerequisite[last] === q.slot) return -10;
    return (
      Math.abs(q.level - wanted) * 3 -
      Number(correct(a, n - 1) && prerequisite[q.slot] === last) -
      Number(!!q.evidence && n >= 2)
    );
  };
  const tail = a.pool.slice(n).sort((x, y) => rank(x) - rank(y));
  a.pool.splice(n, tail.length, ...tail);
}
export function describe(book: RecordBook) {
  const s = book.source?.parser === parser ? book.source : undefined;
  const a = book.current;
  const seen = new Set(
    [...(book.past ?? []), ...(a ? [a] : [])]
      .slice(-4)
      .flatMap((x) => x.pool.slice(0, x.answers.length + 1).map((q) => q.task)),
  );
  return {
    revision: s?.revision ?? '',
    skills: s?.skills ?? [],
    previous: a?.id ?? null,
    saved: a?.answers.length,
    total: a?.pool.length,
    menu: topics.map((topic) => ({
      topic,
      full: references(topic).length,
      count: references(topic, !!s?.dashboard).filter((q) => !seen.has(q.task)).length,
    })),
  };
}
export function transition(book: RecordBook, c: Command, sample = false) {
  if (c.op === 'status') return { info: describe(book) };
  if (c.op === 'start') {
    const info = describe(book);
    check(info.previous === c.previous && info.revision === c.revision);
    const topic = c.topic ?? info.skills[0];
    if (!topic) {
      counters(book).uncovered++;
      return { info, notice: 'No reliable match. Choose a general topic.' };
    }
    const matched = info.skills.includes(topic);
    const project = matched && !!book.source?.dashboard;
    const recent = [...(book.past ?? []), ...(book.current ? [book.current] : [])].slice(-4);
    const seen = new Set(recent.flatMap((a) => a.pool.slice(0, a.answers.length + 1).map((q) => q.task)));
    const all = reserve(topic, project);
    const pool = c.revisionPractice ? all : all.filter((q) => !seen.has(q.task));
    if (!pool.length)
      return { info, repeat: topic, notice: 'No unseen questions left. Choose revision or another topic.' };
    if (!c.topic && pool.length < 10)
      return {
        info,
        offer: { topic, count: pool.length },
        notice: `Short quiz available: ${topic} · ${pool.length} questions. Choose a topic to begin.`,
      };
    const label = sample
      ? 'Sample'
      : c.revisionPractice
        ? 'Revision'
        : matched
          ? 'Résumé skill'
          : 'General practice';
    book.past = recent;
    const gaps = new Set(
      recent.flatMap((a) =>
        a.answers.flatMap((_, i) => (correct(a, i) ? [] : [prerequisite[a.pool[i].slot]])),
      ),
    );
    const priority = (q: (typeof pool)[number]) => Math.abs(q.level - 2) - Number(gaps.has(q.slot)) * 2;
    pool.sort((a, b) => priority(a) - priority(b));
    counters(book).started++;
    book.current = {
      id: randomUUID(),
      topic,
      practice: c.practice,
      label,
      revision: info.revision,
      pool,
      answers: [],
      reports: {},
    };
    return { info: describe(book), quiz: view(book.current) };
  }
  const a = book.current;
  check(a && a.id === c.attempt && a.revision === (book.source?.revision ?? ''));
  if (c.op === 'answer') {
    const prior = a.answers.find((x) => x.submission === c.submission);
    if (prior)
      check(prior.question === c.question && prior.version === c.version && prior.option === c.option);
    else {
      const q = a.pool[c.version];
      check(c.version === a.answers.length && q?.id === c.question && q.verified && q.edition <= edition);
      check(c.option === null || q.choices.some((o) => o.id === c.option));
      a.answers.push(c);
      if (a.answers.length === a.pool.length) counters(book).completed++;
      chooseNext(a);
    }
  } else if (c.op === 'report') {
    check(a.pool.slice(0, a.answers.length + 1).some((q) => q.id === c.question));
    if (!a.reports[c.question]) counters(book).reports++;
    a.reports[c.question] = c.reason;
  } else if (c.op === 'feedback') {
    check(!sample && a.answers.length === a.pool.length);
    if (a.useful === undefined) counters(book)[c.useful ? 'helpful' : 'unhelpful']++;
    else check(a.useful === c.useful);
    a.useful = c.useful;
  }
  return { info: describe(book), quiz: view(a) };
}

export function replaceSource(
  book: RecordBook,
  source: ReturnType<typeof analyze>,
  previous: string | null,
  practice: boolean,
) {
  check((book.current?.id ?? null) === previous);
  counters(book).uploads++;
  if (book.source?.revision !== source.revision || book.source.parser !== parser) {
    book.source = source;
    book.current = undefined;
    book.past = [];
  } else if (book.current) return { info: describe(book), quiz: view(book.current) };
  return transition(book, { op: 'start', previous: null, revision: source.revision, practice });
}
