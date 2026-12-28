import React from 'react';
import { Badge } from '@/components/ui';

export const LEVEL_NAMES: Record<number, string> = {
  1: 'Foundation',
  2: 'Application',
  3: 'Analytical',
  4: 'Challenger',
  5: 'Expert',
};

export default function DifficultyBadge({ level, showLabel = true }: { level: number; showLabel?: boolean }) {
  const boundedLevel = Math.max(1, Math.min(5, level || 1));
  const tone = (['info', 'accent', 'warning', 'danger', 'success'] as const)[boundedLevel - 1];
  return (
    <Badge tone={tone} dot>
      <span>Level {boundedLevel}</span>
      {showLabel && <span className="opacity-80 font-normal">· {LEVEL_NAMES[boundedLevel]}</span>}
    </Badge>
  );
}
