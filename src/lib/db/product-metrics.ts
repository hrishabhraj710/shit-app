import { list } from '@vercel/blob';
import { readdir, readFile } from 'node:fs/promises';
import { namespace, readPrivate, sharedStore } from './private-store';
import { samples, samplePrefix, type Sample } from '../quiz/samples';
import type { RecordBook } from '../quiz/engine';
import type { WorkspaceState } from '@/types';

// On-demand bounded reduction, without a shared user index or per-answer analytics write.
export async function productMetrics() {
  const stats = {
    registeredUsers: 0,
    activeRegistered30d: 0,
    returningRegistered: 0,
    anonymousSampleUsers: 0,
    resumeUploads: 0,
    started: 0,
    completed: 0,
    sampleStarts: 0,
    sampleCompletions: 0,
    generationFailures: 0,
    noCoverage: 0,
    helpful: 0,
    unhelpful: 0,
    reports: 0,
    acquisition: {} as Record<string, number>,
    partial: false,
  };
  const visitors = new Set<string>();
  function add(book?: RecordBook, sample = false) {
    if (!book) return;
    const c = book.counts;
    if (c) {
      if (sample) {
        stats.sampleStarts += c.started;
        stats.sampleCompletions += c.completed;
      } else {
        stats.started += c.started;
        stats.completed += c.completed;
        stats.resumeUploads += c.uploads;
      }
      stats.noCoverage += c.uncovered;
      stats.helpful += c.helpful;
      stats.unhelpful += c.unhelpful;
      stats.reports += c.reports;
    }
    if (book.acquisition && /^[a-z]+(:[a-z]+){0,2}$/.test(book.acquisition)) {
      const key = book.acquisition;
      stats.acquisition[key] = (Object.hasOwn(stats.acquisition, key) ? stats.acquisition[key] : 0) + 1;
    }
  }
  function workspace(w: WorkspaceState) {
    if (w.usage?.deleted || !w.profile?.id) return;
    if (!w.profile.id.startsWith('demo-')) {
      stats.registeredUsers++;
      if (Date.parse(w.updated_at) >= Date.now() - 30 * 86400000) stats.activeRegistered30d++;
      if (w.usage?.returned || (w.usage && w.usage.firstDay !== w.updated_at.slice(0, 10)))
        stats.returningRegistered++;
    }
    stats.generationFailures += w.usage?.failures ?? 0;
    stats.resumeUploads += w.resumes?.length ?? 0;
    stats.started += w.sessions?.length ?? 0;
    stats.completed += w.sessions?.filter((s) => s.status === 'completed').length ?? 0;
    add(w.quickQuiz);
  }
  function sample(s: Sample) {
    visitors.add(s.visitor);
    add(s.book, true);
  }
  if (sharedStore()) {
    let available = 16000000;
    for (const prefix of [`${namespace}/workspaces/v2/`, samplePrefix]) {
      const page = await list({ prefix, limit: 150 });
      stats.partial ||= page.hasMore;
      for (let i = 0; i < page.blobs.length; i += 8) {
        await Promise.all(
          page.blobs.slice(i, i + 8).map(async (b) => {
            if (b.size > available) {
              stats.partial = true;
              return;
            }
            available -= b.size;
            const data = await readPrivate<WorkspaceState | Sample>(b.pathname);
            if (!data) return;
            if ('book' in data.value) sample(data.value);
            else workspace(data.value);
          }),
        );
      }
    }
  } else if (!process.env.VERCEL) {
    for (const f of (await readdir('.data/workspaces').catch(() => [])).filter((f) => f.endsWith('.json'))) {
      workspace(JSON.parse(await readFile(`.data/workspaces/${f}`, 'utf8')));
    }
    samples.forEach(sample);
  } else throw new Error('Storage unavailable');
  stats.anonymousSampleUsers = visitors.size;
  return {
    ...stats,
    completionRate: stats.started ? stats.completed / stats.started : null,
    scope:
      'Retained workspaces including demo activity; registered counts exclude demos. Samples counted separately during retention. Acquisition = source:medium:campaign.',
  };
}
