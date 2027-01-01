'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight, BrainCircuit, FileCheck, GitBranch, ShieldCheck, Target, TrendingUp, Zap,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import FileUploadZone from '@/components/FileUploadZone';
import QuickQuiz from '@/components/QuickQuiz';
import { Badge, Card } from '@/components/ui';

const FEATURES = [
  {
    Icon: FileCheck,
    title: 'Grounded in your evidence',
    description: 'Questions come from your uploaded resume, selected repositories, and verified code — never invented claims.',
    tone: 'accent' as const,
  },
  {
    Icon: BrainCircuit,
    title: 'Five-level adaptive engine',
    description: 'Foundation to Expert. Correct streaks raise difficulty; gaps trigger targeted remediation, never random trivia.',
    tone: 'info' as const,
  },
  {
    Icon: TrendingUp,
    title: 'Trustworthy scoring',
    description: 'Server-validated accuracy, base XP, and speed bonuses. Concept mastery outweighs guessing fast.',
    tone: 'success' as const,
  },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink selection:bg-accent-soft selection:text-accent-ink">
      <Navbar />

      <section className="pt-14 pb-16 sm:pt-20 sm:pb-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center">
          <Badge tone="accent" dot className="mb-6 px-3 py-1">
            Evidence-grounded adaptive interview practice
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-6xl">
            Know your resume.
            <span className="block text-accent">Own your interview.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-ink-secondary">
            Turn your projects, skills, and experience into a focused learning experience. Defend every claim
            on your resume before someone asks you about it.
          </p>
          {process.env.NEXT_PUBLIC_QUICK_QUIZ==='on' && <QuickQuiz />}
          <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href="#upload"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-ink px-6 py-3 text-sm font-semibold text-white shadow-sm ui-transition hover:bg-accent"
            >
              Full résumé &amp; GitHub analysis <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#how-it-works"
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-border-bright bg-surface-1 px-6 py-3 text-sm font-semibold text-ink shadow-xs ui-transition hover:bg-surface-2"
            >
              How it works
            </a>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-3.5 w-3.5 text-success" /> GitHub public repo evidence (no write scopes)</span>
            <span className="inline-flex items-center gap-1.5"><Target className="h-3.5 w-3.5 text-accent" /> 85% MCQ-first, 5 levels</span>
            <span className="inline-flex items-center gap-1.5"><Zap className="h-3.5 w-3.5 text-warning" /> Transparent XP breakdown</span>
          </div>
        </div>

        <div id="upload" className="mx-auto mt-12 max-w-4xl px-4 sm:px-6 lg:px-8 scroll-mt-20">
          <FileUploadZone />
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-16 border-t border-border bg-surface-1 py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-accent">Built for depth</p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Practice that stays accountable to your work
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">
              Every question has a source, a concept, and clear answer criteria. When evidence is thin,
              SH!T labels it as a general concept assessment instead of inventing experience.
            </p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {FEATURES.map(({ Icon, title, description, tone }) => (
              <Card key={title} hover>
                <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${
                  tone === 'accent' ? 'bg-accent-soft text-accent border-indigo-200'
                    : tone === 'info' ? 'bg-info-soft text-info border-blue-200'
                      : 'bg-success-soft text-success border-emerald-200'
                }`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{description}</p>
              </Card>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface-subtle p-5">
            <div className="flex items-center gap-3">
              <GitBranch className="h-5 w-5 text-ink-secondary" aria-hidden="true" />
              <p className="text-sm text-ink-secondary">
                <span className="font-semibold text-ink">Resume + GitHub cross-validation</span> classifies claims as verified, partially supported, unverified, or requiring clarification.
              </p>
            </div>
            <Link href="/login?tab=signup" className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent ui-transition hover:text-accent-hover shrink-0">
              Create your account <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-border bg-surface-1 py-7 text-xs text-ink-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-ink">SH!T</span>
            <span>· Adaptive Resume Analysis & Practice</span>
          </div>
          <p>© 2026 SH!T. Built for technical clarity.</p>
        </div>
      </footer>
    </div>
  );
}
