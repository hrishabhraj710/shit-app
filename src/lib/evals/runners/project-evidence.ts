import { syntheticProject } from '../../../../tests/helpers/shit2-projects';
import { buildFallbackQuestion, enforceEvidenceProvenance, validateQuestionDraft } from '../../ai/question-generator';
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
  const checks = {
    project_commit_traceability:q.repo_commit_sha === ev.commit_sha && q.source_reference?.includes(`${ev.path}:3`),
    project_mcq_quality:validateQuestionDraft(q,ctx).ok && q.options?.length === 4 && q.options['ABCD'.indexOf(q.correct_option || '-')]?.includes('roll back'),
    project_unsupported_claim_rejection:unsupported.evidence_status === 'general' && !unsupported.repo_commit_sha && !unsupported.question_text.includes('distributed locking'),
  };
  return Object.entries(checks).map(([name,ok]) => ({name,value:ok ? 100 : 0,unit:'%',passed:!!ok}));
}
