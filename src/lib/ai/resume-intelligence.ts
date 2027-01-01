/**
 * SH!T 2.0 — Stage A/B: structured resume intelligence & concept mapping.
 *
 * Deterministic, zero-cost and fully grounded: every concept node comes from
 * strings already extracted from the learner's own resume / project documents.
 * Nothing is invented, and identical resumes reuse the same cached concept map.
 */
import type { ConceptMap, ConceptNode, ConceptRole, GameplayState, MasteryState, Project, SourceType, TopicMastery } from '@/types';
import { getProjectCorpus, getProjectTopics } from './question-generator';
import { normalizeDocumentExcerpts } from './guardrails';

export interface ResumeIntelligence {
  project_id: string;
  title: string;
  concepts: string[];
  technologies: string[];
  tools: string[];
  methodologies: string[];
  implementation_details: string[];
  quantitative_claims: string[];
  responsibilities: string[];
  achievements: string[];
  decisions: string[];
  source_excerpts: string[];
}

function unique(values: Array<string | undefined | null> | undefined, maxLength = 120): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values || []) {
    const value = (raw || '').replace(/\s+/g, ' ').trim();
    if (value.length < 2 || value.length > maxLength) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

function slug(value: string): string {
  const slugified = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return slugified || 'concept';
}

export function projectFingerprint(project: Project): string {
  const corpus = getProjectCorpus(project);
  // Simple deterministic 32-bit FNV-1a hash; no crypto dependency required.
  let hash = 2166136261;
  for (let i = 0; i < corpus.length; i++) {
    hash ^= corpus.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${corpus.length.toString(36)}-${(hash >>> 0).toString(36)}`;
}

/** Stage A: extract structured facts strictly from existing project data. */
export function deriveResumeIntelligence(project: Project): ResumeIntelligence {
  const ec = project.extracted_content || {};
  const meta = project.project_metadata || {};
  const claims = unique(ec.quantitative_claims, 240);
  return {
    project_id: project.id,
    title: project.title,
    concepts: unique([...(ec.important_concepts || []), ...(ec.interview_topics || []), ...(ec.knowledge_areas || [])]),
    technologies: unique([...(project.technologies || []), ...(ec.technical_stack || [])]),
    tools: unique(ec.tools_used),
    methodologies: unique(ec.methodologies),
    implementation_details: unique(ec.implementation_details, 240),
    quantitative_claims: claims,
    responsibilities: unique([...(ec.problem_statement ? [ec.problem_statement] : []), ...(ec.objective ? [ec.objective] : [])], 240),
    achievements: unique([...(ec.results || []), ...claims]),
    decisions: unique([...(meta.raw_bullet_points || []), ...(meta.explicit_resume_claims || [])], 240),
    source_excerpts: unique(normalizeDocumentExcerpts(meta.document_excerpts).map((d) => d.excerpt), 240),
  };
}

function classifyRole(label: string, index: number, intelligence: ResumeIntelligence): { role: ConceptRole; difficulty: number; source: SourceType } {
  const lower = label.toLowerCase();
  if (/fail|error|retry|timeout|race|bottleneck|crash|incident|fault/.test(lower)) {
    return { role: 'failure_point', difficulty: 4, source: 'implementation_detail' };
  }
  if (/optimi|scal|cache|index|latency|throughput|efficien|cost|capacity|memory|compress/.test(lower)) {
    return { role: 'optimization', difficulty: 4, source: 'implementation_detail' };
  }
  if (/architect|system design|distribut|consistent|shard|replica|queue|stream|microservice/.test(lower)) {
    return { role: 'advanced', difficulty: 5, source: 'skill' };
  }
  if (/percent|%|\d+x|latency|ms|seconds|throughput|requests|accuracy|revenue|stock|inventory|budget/.test(lower)) {
    return { role: 'quantitative', difficulty: 3, source: 'resume_claim' };
  }
  if (/trade-?off|vs\b|versus|constraint|limit|alternative|compare/.test(lower)) {
    return { role: 'advanced', difficulty: 4, source: 'implementation_detail' };
  }
  if (intelligence.tools.some((t) => lower.includes(t.toLowerCase())) || intelligence.methodologies.some((m) => lower.includes(m.toLowerCase()))) {
    return { role: 'dependency', difficulty: 2, source: 'skill' };
  }
  if (intelligence.implementation_details.some((d) => d.toLowerCase().includes(lower))) {
    return { role: 'implementation', difficulty: 2, source: 'implementation_detail' };
  }
  if (index < Math.max(2, Math.ceil(intelligence.concepts.length / 3))) {
    return { role: 'fundamental', difficulty: 1, source: 'skill' };
  }
  return { role: 'supporting', difficulty: 2, source: 'project_document' };
}

function objectiveFor(label: string, role: ConceptRole): string {
  switch (role) {
    case 'fundamental':
      return `Define ${label} and explain its role in the project.`;
    case 'supporting':
      return `Explain how ${label} supports the stated implementation.`;
    case 'implementation':
      return `Identify how ${label} was applied and why it fits the project.`;
    case 'dependency':
      return `Recognize the role and constraints of ${label} in the technical stack.`;
    case 'quantitative':
      return `Interpret and calculate with the quantitative claim involving ${label}.`;
    case 'failure_point':
      return `Diagnose failure modes involving ${label} and choose a safe response.`;
    case 'optimization':
      return `Choose a sound optimization involving ${label} under real constraints.`;
    case 'advanced':
      return `Evaluate trade-offs and scaling decisions involving ${label}.`;
  }
}

/**
 * Stage B: convert extracted resume intelligence into a structured concept graph.
 * Prerequisites are ordered from fundamental/supporting → implementation → advanced.
 */
export function buildConceptMap(project: Project, now = new Date().toISOString()): ConceptMap {
  const intelligence = deriveResumeIntelligence(project);
  const topics = getProjectTopics(project);
  const candidates = unique([
    ...intelligence.concepts,
    ...topics,
    ...intelligence.technologies,
    ...intelligence.tools,
    ...intelligence.methodologies,
    ...intelligence.quantitative_claims.slice(0, 4),
  ], 100).slice(0, 24);

  const nodes: ConceptNode[] = [];
  const byId = new Map<string, ConceptNode>();
  for (let i = 0; i < candidates.length; i++) {
    const label = candidates[i];
    const id = `c-${slug(label)}-${i}`;
    const { role, difficulty, source } = classifyRole(label, i, intelligence);
    const topic = intelligence.concepts.includes(label) || topics.includes(label)
      ? label
      : topics[Math.min(i, topics.length - 1)] || project.title;
    const node: ConceptNode = {
      id,
      concept: label,
      topic,
      role,
      parent_id: null,
      related_ids: [],
      prerequisite_ids: [],
      difficulty,
      learning_objective: objectiveFor(label, role),
      source,
      source_excerpt: intelligence.quantitative_claims.includes(label) ? label : undefined,
      mastery_state: 'unseen',
    };
    nodes.push(node);
    byId.set(id, node);
  }

  if (nodes.length === 0) {
    const fallbackLabel = `${project.title} Fundamentals`;
    nodes.push({
      id: `c-${slug(fallbackLabel)}-0`,
      concept: fallbackLabel,
      topic: fallbackLabel,
      role: 'fundamental',
      parent_id: null,
      related_ids: [],
      prerequisite_ids: [],
      difficulty: 1,
      learning_objective: `Define the core principles of ${project.title}.`,
      source: 'project_document',
      mastery_state: 'unseen',
    });
  }

  // Link prerequisites: fundamentals first, then supporting/implementation, then advanced.
  const rank: Record<ConceptRole, number> = {
    fundamental: 1,
    supporting: 2,
    dependency: 2,
    implementation: 3,
    quantitative: 3,
    failure_point: 4,
    optimization: 4,
    advanced: 5,
  };
  const fundamentals = nodes.filter((n) => n.role === 'fundamental');
  for (const node of nodes) {
    if (node.role === 'fundamental') continue;
    const candidatesForPrereq = fundamentals.filter((f) => f.id !== node.id).slice(0, 2);
    const prereq = candidatesForPrereq.length > 0 ? candidatesForPrereq : nodes.filter((n) => rank[n.role] < rank[node.role]).slice(0, 2);
    node.prerequisite_ids = prereq.map((p) => p.id);
    node.parent_id = prereq[0]?.id || null;
  }
  for (let i = 0; i < nodes.length; i++) {
    nodes[i].related_ids = nodes
      .filter((other, j) => j !== i && (other.topic === nodes[i].topic || other.parent_id === nodes[i].id))
      .slice(0, 3)
      .map((other) => other.id);
  }

  return {
    version: 1,
    project_id: project.id,
    fingerprint: projectFingerprint(project),
    generated_at: now,
    concepts: nodes,
  };
}

function stateFromProgress(progress?: { attempts: number; confidence: number; state: MasteryState }): MasteryState {
  if (!progress || progress.attempts === 0) return 'unseen';
  return progress.state;
}

/** Reuse cached resume intelligence when unchanged; overlay live mastery state. */
export function getOrBuildConceptMap(params: {
  cached?: ConceptMap;
  project: Project;
  masteries?: TopicMastery[];
  gameplay?: GameplayState;
  now?: string;
}): { map: ConceptMap; reused: boolean } {
  const fingerprint = projectFingerprint(params.project);
  const reused = Boolean(params.cached && params.cached.version === 1 && params.cached.project_id === params.project.id && params.cached.fingerprint === fingerprint && Array.isArray(params.cached.concepts) && params.cached.concepts.length > 0);
  const source = reused ? params.cached! : buildConceptMap(params.project, params.now);
  const masteryByTopic = new Map((params.masteries || []).map((m) => [m.topic.toLowerCase(), m]));
  const concepts = source.concepts.map((node) => {
    const progress = params.gameplay?.concepts?.[node.id];
    const topicMastery = masteryByTopic.get(node.concept.toLowerCase()) || masteryByTopic.get(node.topic.toLowerCase());
    const state = progress
      ? stateFromProgress(progress)
      : topicMastery && (topicMastery.attempts || 0) >= 2
        ? topicMastery.mastery_score >= 85
          ? 'proficient'
          : topicMastery.mastery_score >= 60
            ? 'developing'
            : 'learning'
        : 'unseen';
    return {
      ...node,
      difficulty: progress?.difficulty || topicMastery?.current_difficulty || node.difficulty,
      mastery_state: state,
    };
  });
  return { map: { ...source, concepts }, reused };
}
