import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui';

interface MetricCardProps {
  title: string;
  value: string | number;
  subtitle: string;
  icon: LucideIcon;
  gradient?: 'violet' | 'blue' | 'lavender' | 'cyan';
}

const ACCENTS = {
  violet: 'bg-accent-soft text-accent border-indigo-200',
  blue: 'bg-info-soft text-info border-blue-200',
  lavender: 'bg-accent-soft text-accent-ink border-indigo-200',
  cyan: 'bg-success-soft text-success border-emerald-200',
};

export default function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  gradient = 'violet',
}: MetricCardProps) {
  return (
    <Card hover className="p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">{title}</span>
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg border ${ACCENTS[gradient]}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <div className="mt-3 text-3xl font-bold tracking-tight text-ink tabular-nums">{value}</div>
      <p className="mt-1 text-xs text-ink-muted">{subtitle}</p>
    </Card>
  );
}
