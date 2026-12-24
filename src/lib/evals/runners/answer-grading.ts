import type { GoldenCase } from '../dataset';
import { avg, containsNumberNear, extractNumbers, pct, type CaseResult, type Metric } from '../metrics/common';
import { evaluateResponse } from '../../ai/evaluator';
import type { Project, Question } from '../../../types';

function toProject(c: GoldenCase): Project {
  const now = new Date().toISOString();
  return {
    id: `eval-${c.id}`, user_id: 'eval-user', resume_id: 'eval-resume', title: c.project.title,
    category: c.domain, description: c.project.description, technologies: c.project.technologies,
    extracted_content: { problem_statement: c.project.description, objective: c.project.title, technical_stack: c.project.technologies, tools_used: c.project.technologies, methodologies: [], implementation_details: c.project.documents, important_concepts: c.project.constraints, quantitative_claims: c.project.claims, numerical_values: c.project.claims, results: c.project.claims, assumptions: c.project.constraints, interview_topics: c.acceptable_question_categories },
    project_metadata: { raw_bullet_points: c.project.claims, associated_file_names: [], explicit_resume_claims: c.project.claims, supported_by_docs: c.project.documents, inferred_by_ai: [], unverified_points: [], claim_assessments: [], document_excerpts: c.project.documents, analysis_source: 'deterministic_fallback' },
    current_difficulty: c.difficulty_target || 3,
    resume_bullet_source: c.project.claims.join(' '), created_at: now, updated_at: now,
  } as unknown as Project;
}

function toQuestion(c: GoldenCase, b: GoldenCase['answer_benchmarks'][number], i: number): Question {
  const now = new Date().toISOString();
  return {
    id: `q-${c.id}-${i}`, user_id: 'eval-user', project_id: `eval-${c.id}`, session_id: 'eval-session', question_text: b.question,
    options: [], correct_option: undefined, explanation: b.reference_answer, topic: c.project.title, difficulty: c.difficulty_target || 3,
    question_type: b.question_type === 'numerical' ? 'numerical' : b.question_type === 'claim_verification' ? 'claim_verification' : 'open_ended',
    response_format: b.question_type === 'numerical' ? 'numerical' : 'open_text', source_reference: c.project.title,
    source_type: 'implementation_detail', evidence_status: 'verified', evidence_excerpt: c.project.documents[0] || c.project.description,
    rubric: { expected_points: [b.reference_answer], required_concepts: c.acceptable_question_categories.slice(0,3), common_mistakes: [], numeric: b.numerical || null },
    generation_source: 'deterministic', mode: 'adaptive', created_at: now, order_index: i,
  } as unknown as Question;
}

export async function runAnswerGradingEval(cases: GoldenCase[]): Promise<{ cases: CaseResult[]; metrics: Metric[] }> {
  const results: CaseResult[] = [];
  let exact = 0, total = 0; const absErrors: number[] = []; let numericCorrect = 0, numericTotal = 0; let falseReject = 0, validCases = 0; let partialCreditHits = 0, partialCases = 0;
  for (const c of cases) {
    const project = toProject(c);
    for (let i=0;i<c.answer_benchmarks.length;i++) {
      const b = c.answer_benchmarks[i];
      total++;
      if (b.question_type === 'numerical') numericTotal++;
      if (b.expected_verdict === 'partial') partialCases++;
      if (b.expected_verdict === 'strong' || b.expected_verdict === 'adequate') validCases++;
      const q = toQuestion(c,b,i);
      const res = await evaluateResponse({ project, question: q, response: b.question_type==='numerical' ? { numeric_value: extractNumbers(b.candidate_answer)[0], text: b.candidate_answer } : { text: b.candidate_answer } });
      const score = res.score;
      const predictedVerdict = res.verdict;
      const verdictMatch = predictedVerdict === b.expected_verdict || (Math.abs(score - ((b.expected_score_min+b.expected_score_max)/2)) <= 20);
      if (verdictMatch) exact++;
      const targetMid = (b.expected_score_min + b.expected_score_max)/2;
      absErrors.push(Math.abs(score - targetMid));
      if (b.question_type === 'numerical' && b.numerical) {
        const ok = containsNumberNear(String(b.candidate_answer), b.numerical.expected, b.numerical.tolerance);
        const predictedOk = score >= 65;
        if (ok === predictedOk) numericCorrect++;
      }
      if ((b.expected_verdict === 'strong' || b.expected_verdict === 'adequate') && predictedVerdict === 'incorrect') falseReject++;
      if (b.expected_verdict === 'partial' && (predictedVerdict === 'partial' || (score >= 35 && score <= 80))) partialCreditHits++;
      results.push({ caseId: `${c.id}#${i}`, suite:'answer_grading', passed: verdictMatch, metrics:[{name:'score', value:score, unit:'/100'},{name:'target_mid', value:targetMid}], notes:[`predicted=${predictedVerdict} expected=${b.expected_verdict}`] });
    }
  }
  const mae = avg(absErrors);
  const agreement = pct(exact,total);
  const numericAcc = numericTotal ? pct(numericCorrect,numericTotal) : 100;
  const falseRejectRate = validCases ? pct(falseReject,validCases) : 0;
  const partialCreditAccuracy = partialCases ? pct(partialCreditHits,partialCases) : 100;
  return { cases: results, metrics: [
    { name:'human_ai_grading_agreement', value:agreement, unit:'%', threshold:85, passed: agreement >= 85, details:`${exact}/${total}` },
    { name:'mean_absolute_scoring_error', value:mae, unit:'points', threshold:15, passed: mae <= 15 },
    { name:'numerical_evaluation_accuracy', value:numericAcc, unit:'%', threshold:98, passed: numericAcc >= 98, details:`${numericCorrect}/${numericTotal}` },
    { name:'false_rejection_rate', value:falseRejectRate, unit:'%', threshold:5, passed: falseRejectRate <= 5, details:`${falseReject}/${validCases}` },
    { name:'partial_credit_accuracy', value:partialCreditAccuracy, unit:'%', threshold:75, passed: partialCreditAccuracy >= 75, details:`${partialCreditHits}/${partialCases}` },
  ] };
}
