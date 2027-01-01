import { it, expect, vi } from 'vitest';
import { syntheticProject } from './helpers/shit2-projects';
import { generateQuestionBatch, draftToQuestion } from '@/lib/ai/question-generator';
import { coaching, evaluateCandidate, evidenceDeck } from '@/lib/ai/project-interview';
import { projectEvidenceMetrics } from '@/lib/evals/runners/project-evidence';

it('passes the grounding, relevance, choice, intent and source mutation evals', () => {
  expect(projectEvidenceMetrics().filter((m) => !m.passed)).toEqual([]);
});

it.each(['orders.ts','Payments0.txt'])('uses the actual attachment %s and produces a short quiz without generic filler', async (file_name) => {
  vi.stubEnv('AI_DISABLE_EXTERNAL_CALLS', 'true');
  try {
    const project = syntheticProject('payments');
    const excerpt = 'const result = OrderSchema.safeParse(request.body);';
    project.project_metadata = { document_excerpts: [{ file_name, excerpt }] };
    const batch = await generateQuestionBatch(
      Array.from({ length: 10 }, (_, questionIndex) => ({
        project,
        questionIndex,
        totalQuestions: 10,
        mode: 'adaptive' as const,
        targetDifficulty: 2,
      })),
    );
    expect(batch.length).toBeGreaterThan(0);
    expect(batch.length).toBeLessThan(10);
    expect(
      batch.every((q) => q.source_reference === file_name && excerpt.includes(q.evidence_excerpt!)),
    ).toBe(true);
    expect(new Set(batch.map((q) => q.learning_objective)).size).toBe(batch.length);
    project.project_metadata = {
      document_excerpts: [{ file_name, excerpt: 'const result = 0;' }],
    };
    expect(evaluateCandidate(batch[0], project, [])).toBe('source');
  } finally {
    vi.unstubAllEnvs();
  }
});

it('keeps the answer and practice target aligned across option shuffles', () => {
  const p = syntheticProject('payments');
  p.project_metadata = {
    document_excerpts: [{ file_name: 'payments.ts', excerpt: 'return db.transaction(recordPayment);' }],
  };
  const positions = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const draft = evidenceDeck(p, String(i), 'adaptive')[0];
    const parent = draftToQuestion(draft, {
      userId: 'u',
      projectId: p.id,
      sessionId: 's',
      orderIndex: 1,
      id: 'q',
    });
    positions.add(parent.correct_option!);
    expect(parent.options['ABCD'.indexOf(parent.correct_option!)]).toMatch(/roll back/);
    const easy = coaching(parent, false, 'ABCD'[parent.options.findIndex(o => o.includes('expose'))], 'easy')!;
    expect(easy.difficulty).toBe(parent.difficulty - 1);
    expect(easy.options['ABCD'.indexOf(easy.correct_option!)]).toBe('atomicity');
    expect(easy.source_reference).toBe(parent.source_reference);
    expect(evaluateCandidate(easy, p, [parent])).toBe('pass');
  }
  expect(positions.size).toBe(4);
});

it('distinguishes a retry misconception from a visibility mistake on the same line', () => {
  const p = syntheticProject('payments');
  p.project_metadata = { document_excerpts: [{ file_name: 'ledger.ts', excerpt: 'return db.transaction(save);' }] };
  const draft = evidenceDeck(p, 'attempt', 'adaptive')[0];
  const parent = draftToQuestion(draft, { userId:'u', projectId:p.id, sessionId:'s', orderIndex:1, id:'charge' });
  const key = (word: string) => 'ABCD'[parent.options.findIndex(o => o.includes(word))];
  const retry = coaching(parent, false, key('retry'), 's')!;
  const visibility = coaching(parent, false, key('expose'), 's')!;
  expect(retry.question_text).toContain('fresh reader');
  expect(visibility.question_text).toContain('succeed or fail');
  expect(retry.options).not.toEqual(visibility.options);
});
