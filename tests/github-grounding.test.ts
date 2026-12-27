import { describe, it, expect } from 'vitest';
import { buildProjectBrief } from '@/lib/ai/question-generator';
import type { Project } from '@/types';

const project: Project = {
  id: 'p1', user_id: 'u1', title: 'Repo App', category: 'GitHub Repository', description: 'Test', technologies: ['TypeScript'],
  extracted_content: { important_concepts: ['Auth'], interview_topics: ['Auth'], implementation_details: ['Uses middleware'] },
  project_metadata: {
    github_repo: { full_name: 'acme/repo', branch: 'main', commit_sha: 'abc1234def' },
    github_evidence: [{ id:'e1', path:'src/auth.ts', excerpt:'export function requireAuth() { return token; }', kind:'source', commit_sha:'abc1234def', branch:'main' }],
  } as Project['project_metadata'],
  current_difficulty: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
};

describe('GitHub grounding', () => {
  it('includes repo source and evidence excerpts in project brief', () => {
    const brief = buildProjectBrief(project);
    expect(brief).toContain('acme/repo');
    expect(brief).toContain('src/auth.ts');
    expect(brief).toContain('requireAuth');
    expect(brief).toContain('do not invent unseen behavior');
  });
});
