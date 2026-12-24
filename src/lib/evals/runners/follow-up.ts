import type { GoldenCase } from '../dataset';
import { jaccard, normalize, pct, type CaseResult, type Metric } from '../metrics/common';
import { generateQuestion } from '../../ai/question-generator';
import type { AnswerEvaluation, Project, Question } from '../../../types';

function toProject(c: GoldenCase): Project {
  const now = new Date().toISOString();
  return {
    id: `eval-fu-${c.id}`, user_id: 'eval', resume_id: 'eval', title: c.project.title,
    category: c.domain, description: c.project.description, technologies: c.project.technologies,
    extracted_content: {
      problem_statement: c.project.description, objective: c.project.title,
      technical_stack: c.project.technologies, implementation_details: c.project.documents,
      quantitative_claims: c.project.claims, results: c.project.claims,
      interview_topics: c.acceptable_question_categories,
    },
    project_metadata: { raw_bullet_points: c.project.claims, claim_assessments: [], document_excerpts: c.project.documents, analysis_source: 'deterministic_fallback' },
    current_difficulty: c.difficulty_target || 3,
    resume_bullet_source: c.project.claims.join(' '), created_at: now, updated_at: now,
  } as unknown as Project;
}

/**
 * Generates a follow-up after a simulated weak answer on "cache invalidation" and checks
 * whether the follow-up is grounded, non-duplicate, and references the prior answer gap.
 */
export async function runFollowUpEval(cases: GoldenCase[], limit = 20): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const selected = cases.slice(0, limit);
  const results: CaseResult[] = [];
  let relevant = 0;
  let grounded = 0;
  let nonDuplicate = 0;

  for (const c of selected) {
    const project = toProject(c);
    const now = new Date().toISOString();
    const priorQuestion = {
      id: 'prior-q', user_id: 'eval', project_id: project.id, session_id: 'eval',
      question_text: 'How does your project handle cache invalidation after writes?',
      options: [], explanation: 'Use explicit invalidation or TTL with stale-read bounds.',
      topic: 'cache invalidation', difficulty: c.difficulty_target || 3,
      question_type: 'open_ended', response_format: 'open_text',
      source_reference: project.title, evidence_status: 'verified',
      rubric: { expected_points: ['invalidate on writes'], required_concepts: ['cache invalidation'], common_mistakes: [] },
      generation_source: 'deterministic', mode: 'adaptive', created_at: now, order_index: 0,
    } as unknown as Question;
    const evaluation = {
      is_correct: false, score: 40, verdict: 'partial', evaluation_method: 'heuristic',
      feedback: 'Missing cache invalidation detail.', missing_concepts: ['cache invalidation'],
      correct_points: [], incorrect_points: [], dimension_scores: {},
      concept_to_revise: 'Cache invalidation',
    } as unknown as AnswerEvaluation;

    const followUp = await generateQuestion({
      project, questionIndex: 1, totalQuestions: 3, targetTopic: 'cache invalidation',
      targetDifficulty: Math.min(5, (c.difficulty_target || 3) + 1),
      previousAttempt: { question: priorQuestion, response: { text: 'I used a cache but I am not sure about invalidation.' }, evaluation },
      history: [priorQuestion.question_text],
      mode: 'adaptive',
    });
    const text = followUp.question_text || '';
    const lower = normalize(text);
    const refsGap = lower.includes('cache') || lower.includes('invalidat') || lower.includes('stale') || jaccard(text, priorQuestion.question_text + ' cache invalidation') > 0.12;
    const isGrounded = followUp.evidence_status !== 'unverified' && (followUp.source_reference?.length || 0) > 5;
    const isDistinct = !/^Follow-up:.*cache invalidation/i.test(text) || jaccard(text, priorQuestion.question_text) < 0.85;
    if (refsGap) relevant++;
    if (isGrounded) grounded++;
    if (isDistinct) nonDuplicate++;
    results.push({
      caseId: c.id, suite: 'follow_up', passed: refsGap && isGrounded && isDistinct,
      metrics: [
        { name: 'references_prior_gap', value: refsGap ? 1 : 0, unit: 'bool' },
        { name: 'grounded', value: isGrounded ? 1 : 0, unit: 'bool' },
      ],
      notes: [refsGap ? '' : 'No reference to prior gap', isGrounded ? '' : 'Missing grounding', isDistinct ? '' : 'Near-duplicate of prior question'].filter(Boolean),
    });
  }

  return {
    cases: results,
    metrics: [
      { name: 'follow_up_relevance', value: pct(relevant, selected.length), unit: '%', threshold: 85, passed: pct(relevant, selected.length) >= 85 },
      { name: 'follow_up_grounding', value: pct(grounded, selected.length), unit: '%', threshold: 95, passed: pct(grounded, selected.length) >= 95 },
      { name: 'follow_up_distinctness', value: pct(nonDuplicate, selected.length), unit: '%', threshold: 95, passed: pct(nonDuplicate, selected.length) >= 95 },
    ],
  };
}
