import type { Question, SubmitAnswerResponse } from '@/types';

// Keep the grading key server-side until submission, including queued repairs.
export function publicQuestion(q: Question) {
  if (q.mode !== 'project_technical') return q;
  return { ...q, correct_option: undefined, explanation: undefined, rubric: undefined };
}

export function publicSubmission(result: SubmitAnswerResponse) {
  return {
    ...result,
    next_question: result.next_question && publicQuestion(result.next_question),
    follow_up: result.follow_up && publicQuestion(result.follow_up),
  };
}
