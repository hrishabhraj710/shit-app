import { syntheticProject } from '../../../../tests/helpers/shit2-projects';
import { generateQuestionBatch, buildFallbackQuestion, enforceEvidenceProvenance, validateQuestionDraft } from '../../ai/question-generator';
import { evaluateCandidate, evidenceDeck } from '../../ai/project-interview';
import type { Metric } from '../metrics/common';

export function projectEvidenceMetrics(): Metric[] {
  const project = syntheticProject('payments');
  const ev = {
    id:'fixture', path:'src/ledger.ts', kind:'source', start_line:3, end_line:3,
    branch:'release', commit_sha:'b'.repeat(40), repo_full_name:'fixture/ledger',
    excerpt:'return db.transaction(recordPayment);',
  };
  project.project_metadata = {
    github_repo:{full_name:ev.repo_full_name, branch:'main', commit_sha:'a'.repeat(40)},
    github_evidence:[ev],
  };
  const ctx = {project, mode:'project_technical' as const, questionIndex:0, totalQuestions:10};
  const q = buildFallbackQuestion(ctx);
  const unsupported = enforceEvidenceProvenance({...q, generation_source:'ai', question_text:'Why did you implement distributed locking?',evidence_excerpt:'invented'},ctx);
  const pinned = {...project,project_metadata:{...project.project_metadata,
    github_repo:{full_name:ev.repo_full_name,branch:ev.branch,commit_sha:ev.commit_sha}}};
  const example=evidenceDeck(pinned,'fixed','project_technical')[0];
  const paraphrase={...example,question_text:'In src/ledger.ts, predict the effect of a transaction abort.',options:[...example.options].reverse()};
  const other={...example,topic:'CSS',generation_source:'ai' as const,question_text:'In src/ledger.ts, which selector changes the page layout?'};
  const checks = {
    project_valid_source:evaluateCandidate(example,pinned,[])==='pass',
    project_stale_revision:evaluateCandidate(example,project,[])==='source',
    project_invented_quote:evaluateCandidate({...example,evidence_excerpt:'db.commitEverything()'},pinned,[])==='source',
    project_ungrounded_topic:evaluateCandidate(other,pinned,[])==='relevance',
    project_paraphrase_rejection:evaluateCandidate(paraphrase,pinned,[example])==='intent',
    project_reordered_choices:evaluateCandidate({...paraphrase,learning_objective:'alternative'},pinned,[example])==='choices',
    project_equivalent_options:evaluateCandidate({...example,options:['50%','0.5','1','2']},pinned,[])==='options',
    project_commit_traceability:q.repo_commit_sha === ev.commit_sha && q.source_reference?.includes(`${ev.path}:3`),
    project_mcq_quality:validateQuestionDraft(q,ctx).ok && q.options?.length === 4 && q.options['ABCD'.indexOf(q.correct_option || '-')]?.includes('roll back'),
    project_unsupported_claim_rejection:unsupported.evidence_status === 'general' && !unsupported.repo_commit_sha && !unsupported.question_text.includes('distributed locking'),
  };
  return Object.entries(checks).map(([name,ok]) => ({name,value:ok ? 100 : 0,unit:'%',passed:!!ok}));
}

// Exercise the session batch path. Locally generated substitutes never count.
export async function liveProjectProbe(): Promise<Metric> {
  const project = syntheticProject('payments');
  const repo = {full_name:'fixture/payments',branch:'main',commit_sha:'e'.repeat(40)};
  project.project_metadata = {
    github_repo: repo,
    github_evidence: [
      'const parsed = PaymentSchema.safeParse(request.body);\nif (!parsed.success) return response.status(400).end();',
      'export function savePayment(payment) { return db.transaction(() => ledger.insert(payment)); }',
      'const response = await fetch(receiptUrl);\nif (!response.ok) throw new Error("Receipt unavailable");',
    ].map((excerpt,i)=>({id:'sample'+i,path:['validate.ts','ledger.ts','receipt.ts'][i],
      kind:'source',excerpt,commit_sha:repo.commit_sha,branch:repo.branch,repo_full_name:repo.full_name,start_line:1,end_line:excerpt.split('\n').length})),
  };
  const questions = await generateQuestionBatch(['PaymentSchema','savePayment','receiptUrl'].map((targetTopic,i)=>({
    project,projectAI:true,mode:'project_technical' as const,questionIndex:i,totalQuestions:3,targetDifficulty:2,targetTopic,
    seed:'probe-'+i,history:[],
  })),{deadlineMs:Date.now()+10000});
  const count=questions.filter((q,i)=>q.generation_source==='ai' &&
    evaluateCandidate(q,project,questions.slice(0,i))==='pass').length;
  return {name:'live_project_ai_accepted',unit:'questions',value:count,threshold:1,passed:count>0,
    details:count+' of 3 requested slots contained accepted model output. Fallback items excluded. Models: '+
      questions.filter(q=>q.generation_source==='ai').map(q=>q.generation_model).join(', ')};
}
