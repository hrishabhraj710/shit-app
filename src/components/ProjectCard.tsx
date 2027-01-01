import React from 'react';
import Link from 'next/link';
import { ArrowRight, GitBranch, Play } from 'lucide-react';
import type { Project } from '@/types';
import DifficultyBadge from './DifficultyBadge';
import { Badge, Card } from '@/components/ui';

export default function ProjectCard({ project }: { project: Project }) {
  const attempted = project.questions_attempted || 0;
  const accuracy = project.accuracy_rate || 0;
  const lastPracticed = project.last_practiced_at
    ? new Date(project.last_practiced_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : 'Not practiced yet';
  const githubRepo = (project.project_metadata as { github_repo?: { full_name?: string } } | undefined)?.github_repo?.full_name;

  return (
    <Card hover as="article" className="flex flex-col justify-between">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="neutral">{project.category || 'Software Project'}</Badge>
          <DifficultyBadge level={project.current_difficulty || 1} />
        </div>

        <h3 className="mt-4 text-base font-semibold tracking-tight text-ink">{project.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted line-clamp-2">
          {project.description || 'Practice claims and technical concepts for this project.'}
        </p>

        {githubRepo && (
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <GitBranch className="h-3.5 w-3.5" /> {githubRepo}
          </p>
        )}

        {project.technologies && project.technologies.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {project.technologies.slice(0, 5).map((tech, i) => (
              <span key={i} className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                {tech}
              </span>
            ))}
            {project.technologies.length > 5 && (
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-muted">
                +{project.technologies.length - 5}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 border-t border-border pt-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-surface-subtle p-2">
            <span className="block text-[11px] font-medium text-ink-muted">Attempted</span>
            <span className="text-sm font-semibold tabular-nums text-ink">{attempted}</span>
          </div>
          <div className="rounded-lg bg-surface-subtle p-2">
            <span className="block text-[11px] font-medium text-ink-muted">Accuracy</span>
            <span className="text-sm font-semibold tabular-nums text-ink">{accuracy}%</span>
          </div>
          <div className="rounded-lg bg-surface-subtle p-2">
            <span className="block text-[11px] font-medium text-ink-muted">Practiced</span>
            <span className="block truncate text-xs font-semibold text-ink">{lastPracticed}</span>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <Link href={`/projects/${project.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-ink-secondary ui-transition hover:text-accent">
              Details & Claims <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href={`/practice/${project.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3.5 py-2 text-xs font-semibold text-white shadow-xs ui-transition hover:bg-accent"
            >
              Start Practice <Play className="h-3.5 w-3.5 fill-current" />
            </Link>
          </div>
          {(githubRepo || !!project.project_metadata?.document_excerpts?.length) && (
            <Link
              href={`/practice/${project.id}?mode=project_technical`}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent/30 bg-accent-soft/40 px-3 py-1.5 text-[11px] font-semibold text-accent ui-transition hover:bg-accent-soft"
            >
              <GitBranch className="h-3 w-3" /> Project Technical Interview
            </Link>
          )}
        </div>
      </div>
    </Card>
  );
}
