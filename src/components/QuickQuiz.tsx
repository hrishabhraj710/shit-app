'use client';
import Link from 'next/link';
import React, { useEffect, useState, useRef } from 'react';
import type { Command, describe } from '@/lib/quiz/engine';
import type { Topic } from '@/lib/quiz/bank';

type Info = ReturnType<typeof describe>;
type Review = { id: string; stem: string; right: boolean; reason: string; selected: string; answer: string };
type Quiz = {
  attempt: string;
  label: string;
  version: number;
  total: number;
  topic: Topic;
  practice: boolean;
  question?: { id: string; stem: string; choices: { id: string; text: string }[]; project: boolean };
  feedback?: Review;
  review?: Review[];
  score?: number;
  next?: string;
  gaps?: string[];
  reported: string[];
  useful?: boolean;
};
type Save = Extract<Command, { op: 'answer' }>;
const primary = 'rounded-xl bg-accent px-5 py-3 text-white font-semibold disabled:opacity-50';
const secondary =
  'rounded-xl border border-border-bright bg-surface-1 px-4 py-3 font-semibold disabled:opacity-50';
const ceiling = Math.min(30000, Math.max(5000, Number(process.env.NEXT_PUBLIC_QUIZ_WAIT_MS) || 10000));
const pendingKey = 'quick:unsaved';
const sampleKey = 'quick:sample';
// Private browsing may deny storage. A failed cache write must never block a server save.
function tabValue(key: string, value?: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else if (value !== undefined) sessionStorage.setItem(key, value);
    else return sessionStorage.getItem(key);
  } catch {
    /* in-memory selection and server resume remain available */
  }
  return null;
}

export default function QuickQuiz() {
  const [info, setInfo] = useState<Info>();
  const [quiz, setQuiz] = useState<Quiz>();
  const [practice, setPractice] = useState(false);
  const [sample, setSample] = useState(false);
  const [sampleId, setSampleId] = useState('');
  const [file, setFile] = useState<File>();
  const [selection, select] = useState('');
  const [pending, setPending] = useState<Save>();
  const [checked, setChecked] = useState(false);
  const [picker, setPicker] = useState(false);
  const [repeat, setRepeat] = useState<Topic>();
  const [message, say] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [guest, setGuest] = useState(false);
  const active = useRef<AbortController | null>(null);
  const root = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const trace = useRef('');
  function mark(event: string) {
    if (trace.current) performance.mark(`quick:${event}`, { detail: { trace: trace.current } });
  }
  const q = quiz?.question;

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ceiling)]);
    void fetch('/api/quiz', {
      method: 'POST',
      headers: { 'X-Quiz': '1' },
      body: JSON.stringify({ op: 'status' }),
      signal,
    })
      .then(async (r) => {
        const data = await r.json();
        if (signal.aborted) return;
        if (r.ok) setInfo(data.info);
        else if (r.status === 401) setGuest(true);
        else if (!active.current) say(data.error);
        setSampleId(tabValue(sampleKey) ?? '');
      })
      .catch(() => {
        if (!controller.signal.aborted) say('Unable to load saved quizzes. Try a sample or refresh.');
      });
    return () => {
      controller.abort();
      active.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!quiz) return;
    const node = root.current?.querySelector<HTMLElement>('h2');
    node?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [quiz?.version, quiz?.attempt, checked]); // eslint-disable-line react-hooks/exhaustive-deps

  function stop() {
    mark('cancel');
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setWait(0);
    say('Stopped waiting. Resume to check the last confirmed position.');
  }
  async function send(action: Command | FormData, isSample = sample) {
    if (active.current) return;
    const ctrl = new AbortController();
    active.current = ctrl;
    const op = action instanceof FormData ? 'upload' : action.op;
    if (['upload', 'start', 'resume'].includes(op)) {
      trace.current = isSample ? '' : crypto.randomUUID();
      mark(op);
    }
    const save = !(action instanceof FormData) && action.op === 'answer' ? action : undefined;
    if (save) {
      setPending(save);
      tabValue(`${pendingKey}:${save.attempt}`, JSON.stringify(save));
    }
    setBusy(true);
    setWait(0);
    say('');
    const timers = [
      setTimeout(() => setWait(1), 1000),
      setTimeout(() => setWait(5), 5000),
      setTimeout(() => ctrl.abort(), ceiling),
    ];
    try {
      const params = new URLSearchParams(location.search);
      const campaign = ['utm_source', 'utm_medium', 'utm_campaign']
        .map((k, i) => {
          const s = params.get(k)?.toLowerCase();
          if (!s)
            return i === 0 && document.referrer && new URL(document.referrer).origin !== location.origin
              ? 'referral'
              : 'direct';
          return /^(google|linkedin|instagram|reddit|github|referral|organic|social|email|beta|launch|campus|newsletter)$/.test(
            s,
          )
            ? s
            : 'other';
        })
        .join(':');
      if (params.has('utm_source') || !tabValue('quiz:source')) tabValue('quiz:source', campaign);
      const visitor = isSample ? tabValue('quiz:anonymous') || crypto.randomUUID() : '';
      if (isSample) tabValue('quiz:anonymous', visitor);
      const r = await fetch('/api/quiz' + (isSample ? '?sample=1' : ''), {
        method: 'POST',
        credentials: isSample ? 'omit' : 'same-origin',
        headers: {
          'X-Quiz': '1',
          'X-Quiz-Trace': trace.current,
          'X-Sample-Visitor': visitor,
          'X-Acquisition': tabValue('quiz:source') || campaign,
        },
        body: action instanceof FormData ? action : JSON.stringify(action),
        signal: ctrl.signal,
      });
      const data = await r.json();
      if (ctrl.signal.aborted || active.current !== ctrl) return;
      if (!r.ok) {
        if (r.status === 401) setGuest(true);
        if (r.status === 409 && isSample) {
          tabValue(sampleKey, null);
          setSampleId('');
        }
        throw new Error(data.error || 'Please retry.');
      }
      if (!isSample) setInfo(data.info);
      const next: Quiz | undefined = data.quiz;
      if (!next) {
        mark(data.offer ? 'short-offer' : 'no-coverage');
        setQuiz(undefined);
        setPicker(true);
        setRepeat(data.repeat);
        say(data.notice);
        return;
      }
      if (isSample) {
        const id = next.question ? next.attempt : '';
        setSampleId(id);
        tabValue(sampleKey, id || null);
      }
      if (op === 'report' || op === 'feedback') {
        mark(
          op === 'report' &&
            !(action instanceof FormData) &&
            action.op === 'report' &&
            action.reason === 'Duplicate'
            ? 'duplicate-report'
            : op,
        );
        setQuiz(next);
        say('Thank you. Saved privately.');
        return;
      }
      setSample(isSample);
      setQuiz(next);
      setPicker(false);
      setRepeat(undefined);
      if (next.total < 10 && next.version === 0) mark('short-start');
      if (save && next.version === 1) mark('first-saved');
      if (save && !next.question) mark('complete');
      if (next.question)
        requestAnimationFrame(() => {
          if (root.current?.querySelector('input[type=radio]:enabled'))
            mark(next.question?.project ? 'project' : 'shown');
        });
      setChecked(!!(save && next.feedback));
      const storageKey = `${pendingKey}:${next.attempt}`;
      let old: Save | null = null;
      try {
        old = JSON.parse(tabValue(storageKey) ?? 'null');
      } catch {
        tabValue(storageKey, null);
      }
      const retry =
        old && old.attempt === next.attempt && old.question === next.question?.id ? old : undefined;
      if (!retry) tabValue(storageKey, null);
      setPending(retry);
      select(retry?.option ?? '');
      if (retry) say('Answer not confirmed. Retry the same submission.');
    } catch (e) {
      if (active.current !== ctrl) return;
      mark(ctrl.signal.aborted ? 'timeout' : save ? 'save-failed' : 'request-failed');
      say(
        (save ? 'Save unconfirmed. ' : '') +
          (ctrl.signal.aborted
            ? 'Time limit reached. Retry or choose another path.'
            : e instanceof Error
              ? e.message
              : 'Request failed.'),
      );
      if (save)
        requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-retry]')?.focus());
    } finally {
      timers.forEach(clearTimeout);
      if (active.current === ctrl) {
        active.current = null;
        setBusy(false);
        setWait(0);
      }
    }
  }
  useEffect(() => {
    if (!pending) return;
    const online = () => void send(pending);
    window.addEventListener('online', online);
    return () => window.removeEventListener('online', online);
  });
  function begin(topic?: Topic, revisionPractice = false, isSample = false) {
    void send(
      {
        op: 'start',
        topic,
        revisionPractice,
        practice,
        previous: isSample ? null : (info?.previous ?? null),
        revision: isSample ? '' : (info?.revision ?? ''),
      },
      isSample,
    );
  }
  function upload() {
    if (!file) return;
    const f = new FormData();
    f.append('resume', file);
    f.append('previous', info?.previous ?? '');
    f.append('revision', info?.revision ?? '');
    f.append('practice', String(practice));
    void send(f, false);
  }
  function submit(option: string | null) {
    if (!quiz || !q || pending) return;
    void send({
      op: 'answer',
      submission: crypto.randomUUID(),
      version: quiz.version,
      question: q.id,
      attempt: quiz.attempt,
      option,
    });
  }
  function home() {
    setQuiz(undefined);
    setPicker(false);
    setRepeat(undefined);
    setChecked(false);
    setPending(undefined);
    say('');
  }
  function report(id: string) {
    if (!quiz) return null;
    return quiz.reported.includes(id) ? (
      <span>Reported privately</span>
    ) : (
      <select
        className="p-2 bg-surface-1"
        disabled={busy}
        aria-label="Report question"
        value=""
        onChange={(e) =>
          void send({
            op: 'report',
            attempt: quiz.attempt,
            question: id,
            reason: e.target.value as Extract<Command, { op: 'report' }>['reason'],
          })
        }
      >
        <option disabled value="">
          Report question
        </option>
        {['Duplicate', 'Incorrect key', 'Ambiguous', 'Irrelevant'].map((r) => (
          <option key={r}>{r}</option>
        ))}
      </select>
    );
  }
  const sampleButton = (
    <button
      className={secondary}
      disabled={busy && wait < 5}
      onClick={() => {
        if (busy) stop();
        begin('SQL', false, true);
      }}
    >
      Try a sample
    </button>
  );
  return (
    <section
      ref={root}
      aria-label="Quick quiz"
      className="mx-auto mt-6 max-w-2xl scroll-mt-20 text-sm text-ink"
    >
      {!quiz && (
        <div className="space-y-3">
          <p className="text-xs text-ink-muted">
            Quick skill quiz · PDF or TXT up to 1 MB. We save skill matches and answers in your workspace. No AI
            calls. Anonymous samples resume for one hour. Sample records expire within two days.
          </p>
          <Link href="/dashboard" className="inline-block underline">
            Practice from GitHub or project files instead
          </Link>
          <div className="flex flex-wrap justify-center gap-2">
            {info?.previous && (
              <button
                disabled={busy}
                className={primary}
                onClick={() => send({ op: 'resume', attempt: info.previous! }, false)}
              >
                {info.saved === info.total ? 'View results' : `Resume quiz · ${info.saved}/${info.total}`}
              </button>
            )}
            {!!info?.revision && (
              <button disabled={busy} className={secondary} onClick={() => begin()}>
                Start new quiz
              </button>
            )}
            {guest ? (
              <a className={primary} href="/login?next=%2F">
                Sign in to upload résumé
              </a>
            ) : (
              <button disabled={!info || busy} className={secondary} onClick={() => input.current?.click()}>
                Upload résumé
              </button>
            )}
            <input
              aria-label="Quick résumé"
              ref={input}
              hidden
              type="file"
              accept=".txt,.pdf"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f && f.size > 1048576) {
                  say('Quick quiz supports up to 1 MB.');
                  setFile(undefined);
                } else setFile(f);
              }}
            />
            {sampleButton}
            {sampleId && (
              <button
                className={secondary}
                disabled={busy}
                onClick={() => send({ op: 'resume', attempt: sampleId }, true)}
              >
                Resume sample
              </button>
            )}
          </div>
          {file && info && (
            <div className="break-all">
              {file.name}{' '}
              <button disabled={busy} className={primary} onClick={upload}>
                Start from résumé
              </button>
              <p>Replacing a résumé clears earlier quick quizzes.</p>
            </div>
          )}
          <label>
            <input
              type="checkbox"
              checked={practice}
              disabled={busy}
              onChange={(e) => setPractice(e.target.checked)}
            />{' '}
            Practice · explain after each answer
          </label>
        </div>
      )}
      {quiz && (
        <div className="rounded-2xl bg-surface-1 border border-border p-4 text-left shadow-elevated space-y-3">
          <div className="flex justify-between flex-wrap gap-2">
            <strong>
              {quiz.label} · {quiz.topic}
            </strong>
            <button className="underline" disabled={busy} onClick={home}>
              Back to quizzes
            </button>
          </div>
          {q && checked && quiz.feedback ? (
            <>
              <h2 tabIndex={-1} className="font-bold">
                {quiz.feedback.right ? 'Correct' : 'Review'} · {quiz.feedback.answer}
              </h2>
              <p>{quiz.feedback.reason}</p>
              <button className={primary} onClick={() => setChecked(false)}>
                Next
              </button>
            </>
          ) : q ? (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (selection) submit(selection);
              }}
            >
              <p>
                Question {quiz.version + 1} of {quiz.total} {q.project ? '· Project scenario' : ''}
                {!sample && quiz.version === 0 && (
                  <button
                    type="button"
                    className="ml-3 underline"
                    disabled={busy || !!pending}
                    onClick={() => setPicker(!picker)}
                  >
                    Change topic
                  </button>
                )}
              </p>
              <h2
                tabIndex={-1}
                id="quick-stem"
                className="font-semibold text-base whitespace-pre-wrap break-words"
              >
                {q.stem}
              </h2>
              <fieldset aria-labelledby="quick-stem" disabled={busy || !!pending} className="space-y-2">
                {q.choices.map((c) => (
                  <label
                    key={c.id}
                    className={
                      'flex cursor-pointer items-center gap-3 rounded-xl border p-3 min-h-11 focus-within:ring-2 ' +
                      (selection === c.id ? 'border-accent bg-surface-2' : 'border-border')
                    }
                  >
                    <input
                      type="radio"
                      name="choice"
                      value={c.id}
                      checked={selection === c.id}
                      onChange={() => select(c.id)}
                    />
                    <span className="font-mono break-all">{c.text}</span>
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {pending ? (
                  <button
                    data-retry
                    type="button"
                    disabled={busy}
                    className={primary}
                    onClick={() => send(pending)}
                  >
                    Retry save
                  </button>
                ) : (
                  <button disabled={!selection || busy} className={primary}>
                    {quiz.practice ? 'Check answer' : 'Submit & next'}
                  </button>
                )}
                <button
                  type="button"
                  className="p-3"
                  disabled={busy || !!pending}
                  onClick={() => submit(null)}
                >
                  Skip
                </button>
                {report(q.id)}
              </div>
            </form>
          ) : (
            <>
              <h2 tabIndex={-1} className="text-xl font-bold">
                Score · {quiz.score}/{quiz.total}
              </h2>
              <p>
                {quiz.topic} · {quiz.score} correct · {quiz.total - (quiz.score ?? 0)} missed or skipped
              </p>
              <p>{quiz.next}</p>
              {!!quiz.gaps?.length && <p>Practice next: {quiz.gaps.slice(0, 3).join(', ')}</p>}
              <button
                className={primary}
                disabled={busy}
                onClick={() => {
                  home();
                  if (!sample) setPicker(true);
                }}
              >
                Choose next practice
              </button>
              {!sample && quiz.useful === undefined && (
                <div>
                  Did this reveal something useful?{' '}
                  {['Yes', 'No'].map((s, i) => (
                    <button
                      key={s}
                      className="underline p-3"
                      disabled={busy}
                      onClick={() => send({ op: 'feedback', attempt: quiz.attempt, useful: i === 0 })}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {quiz.review?.map((r) => (
                <details key={r.id} className="border-t border-border py-2">
                  <summary>
                    {r.right ? 'Correct' : 'Missed'} · {r.stem}
                  </summary>
                  <p>
                    You: {r.selected} · Answer: {r.answer}
                  </p>
                  <p>{r.reason}</p>
                  {report(r.id)}
                </details>
              ))}
            </>
          )}
        </div>
      )}
      <p role="status" className="mt-2 font-semibold">
        {busy ? (wait ? 'Still waiting for confirmation…' : 'Working…') : message}
      </p>
      {busy && (
        <div>
          <button className={secondary} onClick={stop}>
            Cancel
          </button>
          {wait >= 5 && (
            <>
              {quiz && sampleButton}
              <a href="#upload" className="underline p-2" onClick={stop}>
                Use full upload
              </a>
            </>
          )}
        </div>
      )}
      {!busy && message && quiz && (
        <button className="underline p-2" onClick={home}>
          Return to saved quizzes
        </button>
      )}
      {picker && info && (
        <div className="flex flex-wrap gap-2 justify-center mt-3">
          {info.menu.map((x) => (
            <button
              key={x.topic}
              className={secondary}
              disabled={busy}
              onClick={() => begin(x.topic, !x.count || repeat === x.topic)}
            >
              {x.topic} · {x.count && repeat !== x.topic ? x.count : `Revision (${x.full})`}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
