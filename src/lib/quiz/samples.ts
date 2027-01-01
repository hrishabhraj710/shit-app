import { createHash } from 'node:crypto';
import { collision, namespace, readPrivate, savePrivate, sharedStore } from '../db/private-store';
import { Conflict, transition, type Command, type RecordBook } from './engine';

export type Sample = { book: RecordBook; expires: number; visitor: string };
export const samples = new Map<string, Sample>();
export const samplePrefix = `${namespace}/samples/`;
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');

export async function sampleAction(c: Command, visitor: string, source: string) {
  const now = Date.now();
  for (const [id, s] of samples) if (s.expires <= now) samples.delete(id);
  if (c.op === 'start') {
    if (samples.size >= 500 || c.topic !== 'SQL' || c.previous || c.revision) throw new Conflict();
    const book: RecordBook = { acquisition: source };
    const result = transition(book, c, true);
    const id = book.current!.id;
    const record = { book, expires: now + 3600000, visitor: digest(visitor || id) };
    if (sharedStore()) await savePrivate(samplePrefix + digest(id) + '.json', record, undefined, true);
    else samples.set(id, record);
    return result;
  }
  if (!('attempt' in c)) throw new Conflict();
  const path = samplePrefix + digest(c.attempt) + '.json';
  for (let retry = 0; retry < 2; retry++) {
    const stored = sharedStore() ? await readPrivate<Sample>(path) : null;
    const record = stored?.value ?? samples.get(c.attempt);
    if (!record || record.expires <= Date.now()) throw new Conflict();
    const result = transition(record.book, c, true);
    if (stored && c.op !== 'resume') {
      try {
        await savePrivate(path, record, stored.etag, true);
      } catch (e) {
        if (collision(e)) continue;
        throw e;
      }
    }
    return result;
  }
  throw new Conflict();
}
