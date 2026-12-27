/**
 * SH!T 2.0 — Stage C: structured question blueprint.
 *
 * Deterministic orchestration: chooses concept order, five-level difficulty
 * progression, MCQ-first formats and distinct learning objectives BEFORE any
 * question text is generated. The adaptive engine may replace a planned item
 * with one targeted remediation item, but never creates a follow-up chain.
 */
import type {
  ConceptMap,
  GameplayState,
  InterviewMode,
  MasteryState,
  QuestionBlueprint,
  QuestionBlueprintItem,
  QuestionResponseFormat,
  QuestionType,
  TopicMastery,
} from '@/types';
import { LEVEL_NAMES } from '@/lib/adaptive-engine/types';

export const BLUEPRINT_VERSION = 1 as const;
export const TARGET_MCQ_RATIO = 0.85;

/** 3 Foundation / 3 Application / 2 Analytical / 1 Challenger / 1 Expert for a 10-question adaptive session. */
export function levelPlan(questionLimit: number, mode: InterviewMode = 'adaptive'): number[] {
  const total = Math.max(5, Math.min(15, questionLimit));
  const ratios = mode === 'rapid_fire' ? [0.3, 0.3, 0.2, 0.1, 0.1] : [0.3, 0.3, 0.2, 0.1, 0.1];
  // Largest-remainder allocation guarantees the plan length equals questionLimit exactly.
  const exact = ratios.map((r) => total * r);
  const counts = exact.map((v) => Math.floor(v));
  const order = exact.map((v, i) => ({ i, remainder: v - counts[i] })).sort((a, b) => b.remainder - a.remainder);
  let left = total - counts.reduce((a, b) => a + b, 0);
  for (let k = 0; k < order.length && left > 0; k++) {
    counts[order[k].i] += 1;
    left -= 1;
  }
  const plan: number[] = [];
  for (let level = 1; level <= 5; level++) {
    for (let k = 0; k < counts[level - 1]; k++) plan.push(level);
  }
  return plan;
}

const STATE_RANK: Record<MasteryState, number> = {
  learning: 0,
  unseen: 1,
  developing: 2,
  proficient: 3,
  mastered: 4,
};

function conceptPriority(map: ConceptMap, masteries: TopicMastery[], gameplay?: GameplayState): number {
  const byTopic = new Map(masteries.map((m) => [m.topic.toLowerCase(), m]));
  return map.concepts.reduce((sum, node) => {
    const progress = gameplay?.concepts?.[node.id];
    const state = progress?.state || 'unseen';
    const topicMastery = byTopic.get(node.concept.toLowerCase()) || byTopic.get(node.topic.toLowerCase());
    return sum + STATE_RANK[state] + (topicMastery?.mastery_score || 0) / 100;
  }, 0) / Math.max(1, map.concepts.length);
}

/** Rotate concepts so that consecutive questions test distinct concepts and objectives. */
export function rotateConcepts(map: ConceptMap, count: number, selectedTopic?: string | null): string[] {
  const concepts = [...map.concepts];
  if (selectedTopic) {
    const focused = concepts.filter((c) => c.concept.toLowerCase() === selectedTopic.toLowerCase() || c.topic.toLowerCase() === selectedTopic.toLowerCase());
    if (focused.length > 0) concepts.sort((a, b) => Number(focused.includes(b)) - Number(focused.includes(a)));
  }
  const result: string[] = [];
  const usage = new Map<string, number>();
  let lastId = '';
  for (let i = 0; i < count; i++) {
    const eligible = concepts.filter((c) => c.id !== lastId && (usage.get(c.id) || 0) < 2);
    const pool = eligible.length > 0 ? eligible : concepts.filter((c) => c.id !== lastId);
    const chosen = pool.length > 0 ? pool[i % pool.length] : concepts[i % concepts.length];
    result.push(chosen.id);
    usage.set(chosen.id, (usage.get(chosen.id) || 0) + 1);
    lastId = chosen.id;
  }
  return result;
}

function formatForLevel(level: number, index: number, questionLimit: number): { format: QuestionResponseFormat; type: QuestionType } {
  // MCQ-first: exactly one typed question at the final Expert slot for 8+ questions
  // (90% at 10, 87.5% at 8); shorter sessions stay 100% MCQ.
  if (questionLimit >= 8 && index === questionLimit - 1 && level >= 5) {
    return { format: 'open_text', type: 'compare_defend' };
  }
  return { format: 'multiple_choice', type: 'multiple_choice' };
}

function clampDifficultyForConcept(level: number, mastery: MasteryState, index: number, manualLevel: number | null): number {
  if (manualLevel !== null) return manualLevel;
  // Foundation is always approachable. Never open at Challenger/Expert without evidence.
  if (index === 0 && (mastery === 'unseen' || mastery === 'learning')) return 1;
  if (mastery === 'learning' && level > 2) return 2;
  if (mastery === 'developing' && level > 3) return 3;
  if (mastery === 'mastered' && level <= 3 && index > 2) return Math.min(5, level + 1);
  return level;
}

export interface BuildBlueprintParams {
  project_id: string;
  session_id: string;
  map: ConceptMap;
  masteries?: TopicMastery[];
  gameplay?: GameplayState;
  questionLimit: number;
  mode?: InterviewMode;
  manualLevel?: number | null;
  selectedTopic?: string | null;
  now?: string;
}

export function buildQuestionBlueprint(params: BuildBlueprintParams): QuestionBlueprint {
  const limit = Math.max(5, Math.min(15, params.questionLimit));
  const mode = params.mode || 'adaptive';
  const manualLevel = typeof params.manualLevel === 'number' ? Math.max(1, Math.min(5, Math.round(params.manualLevel))) : null;
  const levels = levelPlan(limit, mode);
  const conceptIds = rotateConcepts(params.map, limit, params.selectedTopic);
  const byId = new Map(params.map.concepts.map((c) => [c.id, c]));
  const byTopic = new Map((params.masteries || []).map((m) => [m.topic.toLowerCase(), m]));
  const avgState = conceptPriority(params.map, params.masteries || [], params.gameplay);

  const items: QuestionBlueprintItem[] = levels.map((level, index) => {
    const conceptId = conceptIds[index % conceptIds.length];
    const node = byId.get(conceptId);
    const progress = params.gameplay?.concepts?.[conceptId];
    const topicMastery = node ? byTopic.get(node.concept.toLowerCase()) || byTopic.get(node.topic.toLowerCase()) : undefined;
    const state: MasteryState = progress?.state || (topicMastery && (topicMastery.attempts || 0) >= 2
      ? topicMastery.mastery_score >= 85 ? 'proficient' : topicMastery.mastery_score >= 60 ? 'developing' : 'learning'
      : 'unseen');
    const difficulty = clampDifficultyForConcept(level, state, index, manualLevel);
    const { format, type } = formatForLevel(difficulty, index, limit);
    return {
      order_index: index + 1,
      concept_id: conceptId,
      topic: node?.concept || 'General',
      difficulty,
      response_format: format,
      question_type: type,
      learning_objective: node?.learning_objective || `Master ${LEVEL_NAMES[difficulty]} understanding of ${node?.concept || 'this project'}.`,
      remediation_for: null,
    };
  });

  const mcqRatio = items.filter((i) => i.response_format === 'multiple_choice').length / items.length;
  return {
    version: BLUEPRINT_VERSION,
    project_id: params.project_id,
    session_id: params.session_id,
    objective: avgState < 2
      ? `Build conceptual mastery from Foundation upward across ${new Set(items.map((i) => i.topic)).size} distinct concepts.`
      : `Advance from ${LEVEL_NAMES[items[0]?.difficulty || 1]} to ${LEVEL_NAMES[items[items.length - 1]?.difficulty || 5]} while strengthening weaker concepts.`,
    mcq_ratio_target: Math.max(TARGET_MCQ_RATIO, mcqRatio),
    items,
    created_at: params.now || new Date().toISOString(),
  };
}

/** One targeted, easier MCQ that repairs a specific gap before rotating concepts. */
export function buildRemediationBlueprintItem(params: {
  map: ConceptMap;
  topic: string;
  conceptId?: string;
  currentDifficulty: number;
  parentQuestionId: string;
  misconception?: string;
}): QuestionBlueprintItem {
  const node = params.conceptId
    ? params.map.concepts.find((c) => c.id === params.conceptId)
    : params.map.concepts.find((c) => c.concept.toLowerCase() === params.topic.toLowerCase() || c.topic.toLowerCase() === params.topic.toLowerCase());
  const prerequisite = node?.prerequisite_ids?.[0]
    ? params.map.concepts.find((c) => c.id === node.prerequisite_ids[0])
    : undefined;
  const focus = prerequisite?.concept || node?.concept || params.topic;
  return {
    order_index: 0,
    concept_id: node?.id || '',
    topic: node?.concept || params.topic,
    difficulty: Math.max(1, params.currentDifficulty - 1),
    response_format: 'multiple_choice',
    question_type: 'multiple_choice',
    learning_objective: `Repair the ${params.misconception || 'knowledge gap'} by confirming the core principle of ${focus} before advancing.`,
    remediation_for: params.parentQuestionId,
  };
}
