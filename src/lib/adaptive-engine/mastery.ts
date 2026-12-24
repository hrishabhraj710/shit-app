import {
  AnswerAttempt,
  ConfidenceLevel,
  MasteryProfile,
  PracticeSession,
  Project,
  RevisionItem,
  TopicMastery,
  WorkspaceState,
} from '@/types';
import { LEVEL_NAMES } from './types';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

function attemptScore(attempt: AnswerAttempt): number {
  if (typeof attempt.score === 'number') return attempt.score;
  return attempt.is_correct ? 100 : 0;
}

function trendFromHistory(history?: Array<{ score: number }>): number {
  if (!history || history.length < 2) return 0;
  const recent = history.slice(-3);
  const prior = history.slice(0, -3);
  const recentAvg = average(recent.map((h) => h.score));
  if (prior.length === 0) return recentAvg - history[0].score;
  return recentAvg - average(prior.slice(-3).map((h) => h.score));
}

export function buildMasteryProfile(state: WorkspaceState, userId: string): MasteryProfile {
  const attempts = state.attempts
    .filter((a) => a.user_id === userId)
    .sort((a, b) => new Date(a.answered_at).getTime() - new Date(b.answered_at).getTime());
  const projects = state.projects.filter((p) => p.user_id === userId);
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const masteries = state.topicMasteries.filter((m) => m.user_id === userId);

  // ---- Project mastery -----------------------------------------------------
  const projectMastery = projects.map((project) => {
    const pAttempts = attempts.filter((a) => a.project_id === project.id);
    const pMasteries = masteries.filter((m) => m.project_id === project.id);
    const mastered = pMasteries.filter((m) => m.mastery_score >= 75).length;
    const attemptsScore = average(pAttempts.map(attemptScore));
    const accuracy =
      pAttempts.length > 0
        ? Math.round((pAttempts.filter((a) => a.is_correct).length / pAttempts.length) * 100)
        : 0;
    const topicScore = average(pMasteries.map((m) => m.mastery_score));
    const masteryScore = pMasteries.length > 0 ? topicScore : attemptsScore;
    const recent = pAttempts.slice(-5).map(attemptScore);
    const prior = pAttempts.slice(-10, -5).map(attemptScore);
    const trend = recent.length && prior.length ? average(recent) - average(prior) : 0;
    const currentLevel =
      pMasteries.length > 0
        ? Math.max(...pMasteries.map((m) => m.current_difficulty))
        : project.current_difficulty || 1;
    return {
      project_id: project.id,
      title: project.title,
      attempts: pAttempts.length,
      accuracy,
      average_score: attemptsScore,
      mastery_score: masteryScore,
      current_level: currentLevel,
      mastered_topics: mastered,
      total_topics: pMasteries.length,
      trend,
    };
  });

  // ---- Topic mastery -------------------------------------------------------
  const topicMastery = masteries
    .map((m) => {
      const project = projectById.get(m.project_id);
      return {
        topic: m.topic,
        project_id: m.project_id,
        project_title: project?.title || 'Project',
        accuracy: m.accuracy || 0,
        average_score: m.average_score ?? m.mastery_score ?? 0,
        current_level: m.current_difficulty || 1,
        mastery_score: m.mastery_score || 0,
        attempts: m.attempts ?? (m.correct_count || 0) + (m.incorrect_count || 0),
        average_time_ms: m.average_time_ms ?? 0,
        trend: trendFromHistory(m.score_history),
        remediation_active: Boolean(m.remediation?.active),
      };
    })
    .sort((a, b) => a.mastery_score - b.mastery_score);

  // ---- Difficulty breakdown ------------------------------------------------
  const difficultyPerformance = [1, 2, 3, 4, 5].map((level) => {
    const levelAttempts = attempts.filter((a) => a.difficulty_at_attempt === level);
    const accuracy =
      levelAttempts.length > 0
        ? Math.round((levelAttempts.filter((a) => a.is_correct).length / levelAttempts.length) * 100)
        : 0;
    return {
      level,
      name: LEVEL_NAMES[level],
      attempts: levelAttempts.length,
      accuracy,
      average_score: average(levelAttempts.map(attemptScore)),
    };
  });

  // ---- Repeated mistakes ---------------------------------------------------
  const conceptCounts = new Map<
    string,
    { concept: string; topic: string; count: number; last_at: string; project_id: string; prerequisite?: string }
  >();
  for (const a of attempts) {
    if (a.is_correct && attemptScore(a) >= 65) continue;
    const concepts = a.evaluation?.missing_concepts?.length
      ? a.evaluation.missing_concepts
      : [a.evaluation?.concept_to_revise || a.topic];
    for (const rawConcept of concepts.slice(0, 3)) {
      const concept = rawConcept.trim();
      if (!concept) continue;
      const key = `${a.project_id}::${a.topic}::${concept.toLowerCase()}`;
      const existing = conceptCounts.get(key);
      if (existing) {
        existing.count += 1;
        if (new Date(a.answered_at).getTime() > new Date(existing.last_at).getTime()) {
          existing.last_at = a.answered_at;
        }
      } else {
        conceptCounts.set(key, {
          concept,
          topic: a.topic,
          count: 1,
          last_at: a.answered_at,
          project_id: a.project_id,
          prerequisite: a.evaluation?.concept_to_revise,
        });
      }
    }
  }
  const repeatedMistakes = Array.from(conceptCounts.values())
    .filter((m) => m.count >= 2)
    .sort((a, b) => b.count - a.count || new Date(b.last_at).getTime() - new Date(a.last_at).getTime())
    .slice(0, 10);

  // ---- Time stats ----------------------------------------------------------
  const timedAttempts = attempts.filter((a) => typeof a.time_spent_ms === 'number' && a.time_spent_ms! > 0);
  const timeStats = {
    average_time_ms: average(timedAttempts.map((a) => a.time_spent_ms!)),
    median_time_ms: median(timedAttempts.map((a) => a.time_spent_ms!)),
    by_level: [1, 2, 3, 4, 5].map((level) => ({
      level,
      average_time_ms: average(
        timedAttempts.filter((a) => a.difficulty_at_attempt === level).map((a) => a.time_spent_ms!)
      ),
    })),
  };

  // ---- Improvement over time ----------------------------------------------
  const WINDOW = 5;
  const recent = attempts.slice(-WINDOW);
  const prior = attempts.slice(-WINDOW * 2, -WINDOW);
  const recentScore = average(recent.map(attemptScore));
  const priorScore = average(prior.map(attemptScore));
  const deltaScore = prior.length > 0 ? recentScore - priorScore : 0;
  const recentAcc = recent.length
    ? Math.round((recent.filter((a) => a.is_correct).length / recent.length) * 100)
    : 0;
  const priorAcc = prior.length
    ? Math.round((prior.filter((a) => a.is_correct).length / prior.length) * 100)
    : 0;
  const deltaAccuracy = prior.length > 0 ? recentAcc - priorAcc : 0;
  const direction =
    deltaScore >= 5 ? 'improving' : deltaScore <= -5 ? 'declining' : 'steady';
  const points = attempts.slice(-20).map((a) => ({
    date: a.answered_at,
    score: attemptScore(a),
    accuracy: a.is_correct ? 100 : 0,
  }));

  // ---- Confidence calibration ---------------------------------------------
  const confidenceNum = (c?: ConfidenceLevel | null): number | null =>
    c === 'low' ? 1 : c === 'medium' ? 2 : c === 'high' ? 3 : null;
  const withConfidence = attempts.filter((a) => confidenceNum(a.confidence) != null);
  const avgConfidence = withConfidence.length
    ? Number(
        (
          withConfidence.reduce((s, a) => s + (confidenceNum(a.confidence) || 0), 0) /
          withConfidence.length
        ).toFixed(2)
      )
    : null;
  // Expected score by confidence: 40 / 70 / 92. Positive gap means overconfident.
  const expectedByConfidence: Record<number, number> = { 1: 40, 2: 70, 3: 92 };
  const calibrationGap = withConfidence.length
    ? Math.round(
        average(withConfidence.map(attemptScore)) -
          average(withConfidence.map((a) => expectedByConfidence[confidenceNum(a.confidence)!]))
      )
    : null;
  const confidenceByLevel = (['low', 'medium', 'high'] as ConfidenceLevel[])
    .map((confidence) => {
      const items = withConfidence.filter((a) => a.confidence === confidence);
      return {
        confidence,
        attempts: items.length,
        average_score: average(items.map(attemptScore)),
      };
    })
    .filter((c) => c.attempts > 0);

  // ---- Revision plan -------------------------------------------------------
  const revisionPlan: RevisionItem[] = [];
  const seenTopics = new Set<string>();

  for (const t of topicMastery) {
    const key = `${t.project_id}::${t.topic}`;
    if (seenTopics.has(key)) continue;
    const mastery = masteries.find(
      (m) => m.project_id === t.project_id && m.topic === t.topic
    );
    if (!mastery) continue;
    const failedEnough = mastery.incorrect_count >= 2 || (mastery.accuracy < 60 && mastery.incorrect_count >= 1);
    if (t.remediation_active || failedEnough || t.mastery_score < 55) {
      if (t.remediation_active || failedEnough || t.mastery_score < 55) {
        seenTopics.add(key);
        revisionPlan.push({
          id: `rev-${t.project_id}-${t.topic}`.replace(/\s+/g, '-').toLowerCase(),
          concept: mastery.remediation?.prerequisite || mastery.mistake_patterns?.[0]?.concept || t.topic,
          topic: t.topic,
          project_id: t.project_id,
          project_title: t.project_title,
          priority: t.remediation_active || t.accuracy < 50 ? 'high' : 'medium',
          reason: t.remediation_active
            ? `Remediation in progress for ${mastery.remediation?.prerequisite || t.topic}.`
            : `${t.accuracy}% accuracy across ${t.attempts} attempts at Level ${t.current_level}.`,
          prerequisite: mastery.remediation?.prerequisite,
          action: 'remedial_question',
          recommended_level: Math.max(1, Math.min(5, t.current_level - 1 || 1)),
        });
      }
    }
  }

  for (const mistake of repeatedMistakes) {
    if (revisionPlan.length >= 8) break;
    const already = revisionPlan.some(
      (r) => r.project_id === mistake.project_id && r.topic === mistake.topic
    );
    if (already) continue;
    const project = projectById.get(mistake.project_id);
    if (!project) continue;
    revisionPlan.push({
      id: `rev-mistake-${mistake.concept}`.replace(/\s+/g, '-').toLowerCase(),
      concept: mistake.concept,
      topic: mistake.topic,
      project_id: mistake.project_id,
      project_title: project.title,
      priority: mistake.count >= 3 ? 'high' : 'medium',
      reason: `Missed ${mistake.count} times. Rebuild this concept before returning to harder questions.`,
      prerequisite: mistake.prerequisite,
      action: 'remedial_question',
      recommended_level: 1,
    });
  }

  // Projects with quantitative claims but weak quantitative performance
  const quantAttempts = attempts.filter((a) => a.difficulty_at_attempt === 3 || a.question_type === 'numerical' || a.question_type === 'claim_verification');
  const quantScore = average(quantAttempts.map(attemptScore));
  if (quantAttempts.length >= 2 && quantScore < 65) {
    for (const project of projects) {
      if (revisionPlan.length >= 10) break;
      const claims = project.extracted_content?.quantitative_claims || [];
      if (claims.length === 0) continue;
      if (revisionPlan.some((r) => r.project_id === project.id && r.action === 'claim_practice')) continue;
      revisionPlan.push({
        id: `rev-claims-${project.id}`,
        concept: 'Quantitative claim defense',
        topic: 'Quantitative Defense',
        project_id: project.id,
        project_title: project.title,
        priority: 'medium',
        reason: `Analytical accuracy is ${quantScore}%. Practice defending ${claims.length} claim(s) with numbers.`,
        action: 'claim_practice',
        recommended_level: 3,
      });
    }
  }

  const priorityRank = { high: 0, medium: 1, low: 2 } as const;
  revisionPlan.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  return {
    user_id: userId,
    generated_at: new Date().toISOString(),
    project_mastery: projectMastery,
    topic_mastery: topicMastery,
    difficulty_performance: difficultyPerformance,
    repeated_mistakes: repeatedMistakes,
    time_stats: timeStats,
    improvement: {
      window: WINDOW,
      delta_score: deltaScore,
      delta_accuracy: deltaAccuracy,
      direction,
      points,
    },
    confidence: {
      average_confidence: avgConfidence,
      calibration_gap: calibrationGap,
      by_level: confidenceByLevel,
    },
    revision_plan: revisionPlan.slice(0, 10),
  };
}

/** Picks the weakest topics across a project for the Weakness Hunter mode. */
export function pickWeakTopics(
  masteries: TopicMastery[],
  project: Project,
  limit = 4
): string[] {
  const projectMasteries = masteries
    .filter((m) => m.project_id === project.id)
    .sort((a, b) => {
      const aScore = a.mastery_score + (a.remediation?.active ? -15 : 0);
      const bScore = b.mastery_score + (b.remediation?.active ? -15 : 0);
      return aScore - bScore;
    });
  const picked = projectMasteries.slice(0, limit).map((m) => m.topic);
  if (picked.length > 0) return picked;

  // No mastery data yet: fall back to the project's own interview topics.
  const topics = project.extracted_content?.interview_topics?.slice(0, limit) || [];
  if (topics.length > 0) return topics;
  return project.extracted_content?.important_concepts?.slice(0, limit) || ['Core project concepts'];
}

/** Weakest project for "continue where you struggle" actions. */
export function pickFocusProject(state: WorkspaceState, userId: string): Project | null {
  const projects = state.projects.filter((p) => p.user_id === userId);
  if (projects.length === 0) return null;
  let best = projects[0];
  let bestScore = Infinity;
  for (const p of projects) {
    const ms = state.topicMasteries.filter((m) => m.user_id === userId && m.project_id === p.id);
    const score = ms.length === 0 ? 50 : average(ms.map((m) => m.mastery_score));
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

export function summarizeSessions(sessions: PracticeSession[], projects: Project[]) {
  const projectById = new Map(projects.map((p) => [p.id, p]));
  return sessions.map((s) => ({
    id: s.id,
    project_id: s.project_id,
    project_title: projectById.get(s.project_id)?.title || 'Project',
    mode: s.mode || 'adaptive',
    status: s.status,
    questions_attempted: s.questions_attempted,
    correct_answers: s.correct_answers,
    average_score:
      s.questions_attempted > 0
        ? Math.round((s.total_score_sum || 0) / s.questions_attempted)
        : 0,
    started_at: s.started_at,
    completed_at: s.completed_at || null,
    report: s.report || null,
  }));
}
