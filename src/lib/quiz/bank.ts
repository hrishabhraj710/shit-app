import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { choiceKey, distinctChoices, reasoning } from './quality';

export const edition = 2;
export const topics = [
  'SQL',
  'Python',
  'Analytics',
  'Finance',
  'Product',
  'Mechanical',
  'Marketing',
] as const;
export type Topic = (typeof topics)[number];
type Row = [
  task: string,
  level: number,
  stem: string,
  answer: string,
  b: string,
  c: string,
  d: string,
  why: string,
];

// The first choice is the editorial key. Never send rows, source indexes or task IDs to a client.
const rows: Record<Topic, Row[]> = {
  SQL: [
    [
      'joins.preserve',
      1,
      'Customers is on the left and orders on the right. Which join retains every customer and only matching orders, even with no orders at all?',
      'LEFT JOIN',
      'INNER JOIN',
      'RIGHT JOIN',
      'CROSS JOIN',
      'A left join keeps unmatched left rows and fills right columns with NULL.',
    ],
    [
      'filters.groups',
      1,
      'Which SQL clause filters groups by SUM(amount) after grouping?',
      'HAVING',
      'WHERE',
      'ORDER BY',
      'GROUP BY',
      'HAVING evaluates a condition on each group after aggregation.',
    ],
    [
      'null.test',
      1,
      'Which predicate is true exactly when a nullable date d is missing in standard SQL?',
      'd IS NULL',
      'd = NULL',
      'd <> NULL',
      'd IS NOT NULL',
      'Equality with NULL returns unknown. IS NULL tests absence directly.',
    ],
    [
      'counts.distinct',
      2,
      'Orders may repeat a customer_id. Which expression counts distinct non-null customer IDs?',
      'COUNT(DISTINCT customer_id)',
      'COUNT(customer_id)',
      'SUM(DISTINCT customer_id)',
      'MAX(customer_id)',
      'DISTINCT removes repeats before COUNT counts non-null values.',
    ],
    [
      'sets.duplicates',
      2,
      'Scenario: two feeds contain identical event rows. Which operator stacks both feeds and keeps every occurrence?',
      'UNION ALL',
      'UNION',
      'INTERSECT',
      'EXCEPT',
      'UNION ALL concatenates rows without removing duplicates.',
    ],
    [
      'patterns.prefix',
      2,
      'Which LIKE pattern matches every string beginning with AB, including AB itself, and no other strings?',
      "'AB%'",
      "'%AB'",
      "'AB_'",
      "'%AB%'",
      'The trailing % matches zero or more characters after the fixed prefix.',
    ],
    [
      'sorting.ties',
      2,
      'Scenario: paginate newest orders first. Dates can tie; id is unique. Which ORDER BY list guarantees a deterministic order?',
      'date DESC, id ASC',
      'date DESC, date ASC',
      'id ASC, date DESC',
      'date ASC, id DESC',
      'Sort newest first, then use a unique tie-breaker inside each date.',
    ],
    [
      'windows.rank',
      3,
      'Scores are 9, 9, 7. Which window function ordered by score DESC assigns ranks 1, 1, 2?',
      'DENSE_RANK()',
      'RANK()',
      'ROW_NUMBER()',
      'PERCENT_RANK()',
      'Dense ranks share ties and leave no gap before the next score.',
    ],
    [
      'aggregates.empty',
      3,
      'A query without GROUP BY matches zero rows. What does SELECT SUM(amount) return in standard SQL?',
      'One row: NULL',
      'One row: 0',
      'Zero rows',
      'A query error',
      'An ungrouped aggregate returns one row; SUM over no inputs is NULL.',
    ],
    [
      'subqueries.unknown',
      3,
      'What is the SQL truth value of 3 NOT IN (1, NULL) under standard three-valued logic?',
      'UNKNOWN',
      'TRUE',
      'FALSE',
      'Syntax error',
      '3 differs from 1, but comparison with NULL is unknown. TRUE AND UNKNOWN is unknown.',
    ],
  ],
  Python: [
    [
      'lists.alias',
      1,
      'In Python 3, a = [1]; b = a; b.append(2). What is a now?',
      '[1, 2]',
      '[1]',
      '[2]',
      'None',
      'Both names reference the same mutable list.',
    ],
    [
      'slicing.stop',
      2,
      'What does list(range(6))[1:5:2] evaluate to in Python 3?',
      '[1, 3]',
      '[1, 3, 5]',
      '[2, 4]',
      '[1, 2, 3, 4]',
      'Start at index 1, step by 2 and stop before index 5.',
    ],
    [
      'iterators.consume',
      3,
      'In Python 3, it = iter([2, 4]); next(it). What does sum(it) return next?',
      '4',
      '6',
      '2',
      '0',
      'next consumes 2. Only 4 remains for sum.',
    ],
    [
      'lists.copy',
      2,
      'In Python 3, a = [1]; b = a.copy(); b[0] = 7. What does a[0] return?',
      '1',
      '7',
      '0',
      'None',
      'copy creates a new outer list. Replacing its element does not change the original.',
    ],
    [
      'mapping.lookup',
      2,
      'Scenario: counts is an empty Python dict. Which expression returns zero for a missing key without modifying counts?',
      "counts.get('x', 0)",
      "counts.setdefault('x', 0)",
      "counts['x'] or 0",
      "counts.pop('x')",
      'get returns its default without inserting a missing key.',
    ],
    [
      'functions.defaults',
      3,
      'Python 3: a function appends one item to its default list argument and returns its length. Starting with an empty default, what lengths do two calls without arguments return?',
      '1 then 2',
      '1 then 1',
      '0 then 1',
      '2 then 2',
      'A mutable default is created once when the function is defined and reused by both calls.',
    ],
  ],
  Analytics: [
    [
      'location.outlier',
      1,
      'Which statistic reports the middle observation of an odd-sized ordered sample?',
      'Median',
      'Mean',
      'Range',
      'Variance',
      'The median is the central order statistic.',
    ],
    [
      'rates.denominator',
      2,
      'Scenario: 40 of 200 visitors sign up. What is the visitor-to-signup rate?',
      `${(40 / 200) * 100}%`,
      '5%',
      '25%',
      '80%',
      'Divide 40 signups by all 200 visitors.',
    ],
    [
      'rates.pooled',
      3,
      'Two disjoint cohorts convert 1 of 10 and 9 of 30 visitors. What is their combined conversion rate?',
      `${((1 + 9) / (10 + 30)) * 100}%`,
      '20%',
      '30%',
      '40%',
      'Pool the counts: 10 conversions across 40 visitors.',
    ],
  ],
  Finance: [
    [
      'profit.gross',
      1,
      'Which cost is subtracted from net sales to calculate gross profit?',
      'Cost of goods sold',
      'Interest expense',
      'Income tax expense',
      'Sales commissions',
      'Gross profit is net sales less cost of goods sold.',
    ],
    [
      'returns.compound',
      2,
      '₹100 earns 10% annually, compounded yearly for two years. No fees. What is the ending balance?',
      `₹${(100 * 1.1 ** 2).toFixed(0)}`,
      '₹120',
      '₹110',
      '₹122',
      'The second year earns interest on ₹110, adding ₹11.',
    ],
    [
      'valuation.discount',
      3,
      'At a 10% annual discount rate, what is the present value of ₹110 received exactly one year from now?',
      `₹${(110 / 1.1).toFixed(0)}`,
      '₹121',
      '₹99',
      '₹110',
      'Divide the future cash flow by 1.10 for one year.',
    ],
  ],
  Product: [
    [
      'retention.cohort',
      1,
      'Which metric directly measures whether new users return exactly seven days after signup?',
      'Day 7 retention',
      'Daily active users',
      'Signup conversion',
      'Monthly churn',
      'Day 7 retention tracks returns within the original signup cohort.',
    ],
    [
      'experiments.assignment',
      2,
      'Scenario: test two onboarding flows. Which assignment best limits self-selection bias?',
      'Randomize eligible users',
      'Let users choose a flow',
      'Split by device price',
      'Assign by signup month',
      'Random allocation separates treatment choice from user preferences.',
    ],
    [
      'priorities.rice',
      3,
      'Use RICE = reach × impact × confidence / effort. With 200 users, impact 2, confidence 50% and effort 4, what is the score?',
      String((200 * 2 * 0.5) / 4),
      '100',
      '25',
      '200',
      'Convert confidence to 0.5, multiply to get 200 and divide by 4.',
    ],
  ],
  Mechanical: [
    [
      'units.force',
      1,
      'Which SI unit measures force?',
      'Newton',
      'Joule',
      'Pascal',
      'Watt',
      'A newton is one kilogram metre per second squared.',
    ],
    [
      'moments.lever',
      2,
      'A 20 N force acts perpendicular to a lever 0.3 m from its pivot. What is the moment magnitude?',
      `${20 * 0.3} N·m`,
      '60 N·m',
      '3 N·m',
      '20 N·m',
      'Multiply force by the perpendicular moment arm.',
    ],
    [
      'stress.axial',
      3,
      'A straight rod carries 600 N axial tension over 30 mm². What is the average normal stress?',
      `${600 / 30} MPa`,
      '2 MPa',
      '200 MPa',
      '0.02 MPa',
      'Force divided by area gives 20 N/mm², equal to 20 MPa.',
    ],
  ],
  Marketing: [
    [
      'reach.unique',
      1,
      'Which advertising metric counts distinct people exposed at least once?',
      'Reach',
      'Impressions',
      'Frequency',
      'Click volume',
      'Reach deduplicates viewers across exposures.',
    ],
    [
      'ads.cpc',
      2,
      'An ad costs ₹600 for 150 clicks and 30 purchases. What is its cost per click?',
      `₹${600 / 150}`,
      '₹20',
      '₹5',
      '₹25',
      'Divide spend by clicks, not purchases.',
    ],
    [
      'ads.roas',
      3,
      'An ad generates ₹900 attributed sales on ₹300 spend. What is ROAS as a multiple?',
      `${900 / 300}×`,
      '2×',
      '0.33×',
      '4×',
      'ROAS divides attributed revenue by ad spend before subtracting costs.',
    ],
  ],
};
const dashboard: Row[] = [
  [
    'reporting.grain',
    2,
    'Your résumé mentions a dashboard. Suppose it needs one row per region. Which GROUP BY list gives that grain?',
    'region',
    'region, order_id',
    'region, day',
    'order_id',
    'Each distinct grouping tuple produces a row. Extra dimensions can split a region.',
  ],
  [
    'reporting.average',
    3,
    'Dashboard scenario based on your résumé: each day has total revenue and a positive order count. Which monthly SQL expression gives mean value per order for any mix of days? Assume decimal division.',
    'SUM(revenue) / SUM(orders)',
    'AVG(revenue / orders)',
    'SUM(revenue / orders)',
    'AVG(revenue) / SUM(orders)',
    'The denominator must count every order. An unweighted average gives each day equal weight.',
  ],
];
const text = z.string().trim().min(1).max(260);
export const candidate = z
  .strictObject({
    slot: text,
    stem: text,
    choices: z.array(z.strictObject({ id: text, text })).length(4),
    key: text,
    reason: text,
    evidence: text.optional(),
  })
  .refine(
    (x) =>
      new Set(x.choices.map((c) => c.id)).size === 4 &&
      x.choices.some((c) => c.id === x.key) &&
      distinctChoices(x.choices.map((c) => c.text)),
  );
type Candidate = z.infer<typeof candidate>;

const cache = new Map<string, ReturnType<typeof buildReferences>>();
export function references(topic: Topic, project = false) {
  const key = `${topic}:${project}`;
  if (!cache.has(key)) cache.set(key, buildReferences(topic, project));
  return cache.get(key)!;
}
function buildReferences(topic: Topic, project: boolean) {
  const list = [...rows[topic]];
  if (project && topic === 'SQL') {
    list[5] = dashboard[0];
    list[9] = dashboard[1];
  }
  return list.map(([slot, level, stem, ...parts]) => {
    const ref = candidate.parse({
      slot,
      stem,
      reason: parts[4],
      key: '0',
      choices: parts.slice(0, 4).map((text, i) => ({ id: String(i), text })),
      evidence: slot.startsWith('reporting.') ? 'dashboard' : undefined,
    });
    return { ...ref, level, topic, task: reasoning(stem) ?? slot };
  });
}

// Strict allowlist: no generated assertion, explanation or key can establish its own correctness.
export function checkBatch(raw: unknown[], refs: ReturnType<typeof references>, recent: Candidate[] = []) {
  const accepted: typeof refs = [];
  const rejected: string[] = [];
  const signature = (x: Candidate) => JSON.stringify(x.choices.map((c) => choiceKey(c.text)).sort());
  for (const item of raw) {
    const parsed = candidate.safeParse(item);
    if (!parsed.success) {
      rejected.push('structure');
      continue;
    }
    const x = parsed.data;
    const ref = refs.find((r) => r.slot === x.slot);
    const task = reasoning(x.stem) ?? x.slot;
    if (
      [...recent.slice(-40), ...accepted].some(
        (r) => (reasoning(r.stem) ?? r.slot) === task || r.stem === x.stem || signature(r) === signature(x),
      )
    ) {
      rejected.push('repeat');
      continue;
    }
    if (
      !ref ||
      ref.stem !== x.stem ||
      ref.reason !== x.reason ||
      ref.evidence !== x.evidence ||
      ref.key !== x.key ||
      !ref.choices.every((c) => x.choices.some((o) => o.id === c.id && o.text === c.text))
    ) {
      rejected.push('unverified');
      continue;
    }
    accepted.push(ref);
  }
  return { accepted, rejected };
}

export function reserve(topic: Topic, project: boolean) {
  const refs = references(topic, project);
  const { accepted } = checkBatch(
    refs.map((r) => ({
      slot: r.slot,
      stem: r.stem,
      choices: r.choices,
      key: r.key,
      reason: r.reason,
      evidence: r.evidence,
    })),
    refs,
  );
  return accepted.map((r) => {
    const choices = r.choices.map((c) => ({ id: randomUUID() as string, text: c.text }));
    const key = choices[r.choices.findIndex((c) => c.id === r.key)].id;
    for (let i = choices.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [choices[i], choices[j]] = [choices[j], choices[i]];
    }
    return { ...r, choices, key, id: randomUUID() as string, edition, verified: true };
  });
}
