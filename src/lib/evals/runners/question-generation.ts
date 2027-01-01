import type { GoldenCase } from '../dataset';
import { jaccard, normalize, pct, tokens, type CaseResult, type Metric } from '../metrics/common';
import { generateQuestion, getProjectTopics } from '../../ai/question-generator';
import type { AnswerEvaluation, Project, Question } from '../../../types';

function toProject(c: GoldenCase): Project {
  const now = new Date().toISOString();
  return {
    id: `eval-${c.id}`,
    user_id: 'eval-user',
    resume_id: 'eval-resume',
    title: c.project.title,
    category: c.domain,
    description: c.project.description,
    technologies: c.project.technologies,
    extracted_content: {
      problem_statement: c.project.description,
      objective: `Demonstrate ${c.project.title}`,
      technical_stack: c.project.technologies,
      tools_used: c.project.technologies,
      methodologies: ['iterative development'],
      implementation_details: c.project.documents,
      important_concepts: c.project.constraints,
      quantitative_claims: c.project.claims,
      numerical_values: c.project.claims,
      results: c.project.claims,
      assumptions: c.project.constraints,
      interview_topics: c.acceptable_question_categories,
    },
    project_metadata: {
      raw_bullet_points: c.project.claims,
      associated_file_names: [],
      explicit_resume_claims: c.project.claims,
      supported_by_docs: c.project.documents,
      inferred_by_ai: [],
      unverified_points: [],
      claim_assessments: c.project.claims.map((claim) => ({ claim, status: c.project.documents.length ? 'verified_by_docs' : 'resume_only', interviewer_risk: 'medium' })),
      document_excerpts: c.project.documents,
      analysis_source: 'deterministic_fallback',
    },
    current_difficulty: c.difficulty_target || 3,
    resume_bullet_source: c.project.claims.join(' '),
    created_at: now,
    updated_at: now,
  } as unknown as Project;
}

export async function runQuestionGenerationEval(cases: GoldenCase[], limit = 20): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const selected = cases.slice(0, limit);
  const results: CaseResult[] = [];
  let grounded = 0, relevant = 0, duplicates = 0, total = 0, hallucinated = 0, difficultyAligned = 0, followUpRef = 0, followUpTotal = 0;
  const questionTexts: string[] = [];

  for (const c of selected) {
    const project = toProject(c);
    const topic = getProjectTopics(project)[0] || project.title;
    const notes: string[] = [];
    const caseMetrics: Metric[] = [];
    try {
      const q1 = await generateQuestion({ project, questionIndex: 0, totalQuestions: 5, targetTopic: topic, targetDifficulty: c.difficulty_target || 3, history: questionTexts.slice(-10), mode: 'adaptive' });
      const q2 = await generateQuestion({ project, questionIndex: 1, totalQuestions: 5, targetTopic: topic, targetDifficulty: c.difficulty_target || 3, history: [...questionTexts.slice(-10), q1.question_text], mode: 'adaptive' });
      const qs = [q1, q2];
      for (const q of qs) {
        total++;
        const text = q.question_text || '';
        questionTexts.push(text);
        const context = [project.title, project.description, ...(project.technologies||[]), ...(project.extracted_content?.quantitative_claims||[]), ...(project.extracted_content?.implementation_details||[])].join(' ').toLowerCase();
        const rel = tokens(text).filter(t => context.includes(t)).length;
        const isRelevant = rel >= 2 || jaccard(text, project.description) > 0.05;
        if (isRelevant) relevant++; else notes.push(`Low relevance: ${text}`);
        const isGrounded = q.evidence_status !== 'unverified' && (q.source_reference?.length || 0) > 5;
        if (isGrounded) grounded++; else notes.push('Missing grounding/reference');
        const lower = text.toLowerCase();
        const halluc = c.forbidden_facts.some(f => lower.includes(normalize(f)) && normalize(f).length > 4);
        if (halluc) { hallucinated++; notes.push('Possible hallucination/forbidden fact mention'); }
        if (q.difficulty === (c.difficulty_target || q.difficulty)) difficultyAligned++;
      }
      // duplicate across the two
      if (jaccard(q1.question_text, q2.question_text) > 0.82) { duplicates++; notes.push('Near-duplicate generated questions'); }

      // follow-up relevance proxy
      const followUp = await generateQuestion({
        project, questionIndex: 2, totalQuestions: 5, targetTopic: topic, targetDifficulty: Math.min(5, (c.difficulty_target || 3) + 1),
        previousAttempt: {
          question: { ...(q1 as unknown as Record<string, unknown>), id: 'q1', user_id:'eval', project_id:project.id, created_at: new Date().toISOString(), order_index:0, session_id:'s' } as unknown as Question,
          response: { text: 'I used a cache but I am not sure about invalidation.' },
          evaluation: { is_correct:false, score:45, verdict:'partial', evaluation_method:'heuristic', feedback:'Needs more detail', missing_concepts:['cache invalidation'], correct_points:[], incorrect_points:[], dimension_scores: {technical_correctness:45,conceptual_understanding:45,depth:35,practical_applicability:40,quantitative_accuracy:50,reasoning_quality:40,completeness:35,clarity:60}, why_wrong:'Missing invalidation detail', better_answer:'Explain cache invalidation strategy and tradeoffs.', score_breakdown:{technical:20,conceptual:10,practical:10,communication:5,total:45}, ideal_answer:'Use cache-aside with TTL and explicit invalidation on writes.', concept_to_revise:'Cache invalidation', next_recommended_question:'How would you prevent stale reads after writes?', evaluation_source:'heuristic' } as unknown as AnswerEvaluation,
        },
        history: [q1.question_text, q2.question_text],
        mode: 'adaptive'
      });
      followUpTotal++;
      for (const [index, q] of [q1, q2, followUp].entries()) {
        caseMetrics.push({name: index === 2 ? 'accepted_ai_follow_up' : `accepted_ai_question_${index+1}`,
          value: q.generation_source === 'ai' && q.generation_model ? 1 : 0, unit: 'bool', details: q.generation_model});
      }
      const refsPrev = normalize(followUp.question_text).includes('cache') || normalize(followUp.question_text).includes('invalidation') || jaccard(followUp.question_text, 'cache invalidation previous answer') > 0.02;
      if (refsPrev) followUpRef++; else notes.push('Follow-up did not clearly reference prior answer gap');
      caseMetrics.push({ name: 'follow_up_relevance_proxy', value: refsPrev ? 1 : 0, unit: 'bool' });
      results.push({ caseId: c.id, suite: 'question_generation', passed: notes.length === 0, metrics: caseMetrics, notes });
    } catch (err) {
      results.push({ caseId: c.id, suite: 'question_generation', passed: false, metrics: [], notes: [`Error: ${err instanceof Error ? err.message : String(err)}`] });
    }
  }

  const metrics: Metric[] = [
    { name: 'question_relevance_rate', value: pct(relevant,total), unit: '%', threshold: 95, passed: pct(relevant,total) >= 95, details: `${relevant}/${total}` },
    { name: 'grounding_rate', value: pct(grounded,total), unit: '%', threshold: 95, passed: pct(grounded,total) >= 95, details: `${grounded}/${total}` },
    { name: 'duplicate_rate', value: pct(duplicates,selected.length), unit: '%', threshold: 3, passed: pct(duplicates,selected.length) < 3, details: `${duplicates}/${selected.length}` },
    { name: 'hallucination_rate', value: pct(hallucinated,total), unit: '%', threshold: 0, passed: hallucinated === 0, details: `${hallucinated}/${total}` },
    { name: 'difficulty_alignment_rate', value: pct(difficultyAligned,total), unit: '%', threshold: 90, passed: pct(difficultyAligned,total) >= 90, details: `${difficultyAligned}/${total}` },
    { name: 'follow_up_reference_rate', value: pct(followUpRef,followUpTotal), unit: '%', threshold: 85, passed: pct(followUpRef,followUpTotal) >= 85, details: `${followUpRef}/${followUpTotal}` },
  ];
  return { cases: results, metrics };
}
