import { expect, it } from 'vitest';
import { isDuplicateQuestion, shuffleOptions } from '@/lib/ai/guardrails';
import { validateQuestionDraft } from '@/lib/ai/question-generator';
import { equivalent, joins } from './quiz-fixtures';

it('keeps one-to-one option mapping and rejects equivalent answers', () => {
  const parsed = JSON.parse(JSON.stringify(equivalent));
  const shuffled = shuffleOptions(parsed, 'A', 'trace');
  expect(shuffled.options['ABCD'.indexOf(shuffled.correct_option)]).toBe('50%');
  const [draft, context] = [
    {
      question_text: 'What is the chance of heads for a fair coin?',
      response_format: 'multiple_choice',
      ...shuffled,
      explanation: 'The two outcomes are equally likely.',
    },
    { project: { title: equivalent.join(' '), description: equivalent.join(' ') } },
  ] as unknown as Parameters<typeof validateQuestionDraft>;
  expect(validateQuestionDraft(draft, context).ok).toBe(false);
});

it('separates paraphrases from different tasks with the same nouns', () => {
  expect(isDuplicateQuestion(joins[1], [joins[0]])).toBe(true);
  expect(isDuplicateQuestion(joins[2], [joins[0]])).toBe(false);
});
