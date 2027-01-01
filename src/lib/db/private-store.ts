import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

export const namespace = process.env.VERCEL_ENV === 'preview' ? 'shit-app/preview' : 'shit-app';
export function sharedStore() {
  return !!(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL && process.env.BLOB_STORE_ID));
}

export async function readPrivate<T>(path: string) {
  const result = await get(path, {
    access: 'private',
    useCache: false,
    abortSignal: AbortSignal.timeout(5000),
  });
  if (!result) return null;
  if (result.statusCode !== 200 || !result.stream || !result.blob.etag)
    throw new Error('Storage unavailable');
  const value = (await new Response(result.stream).json()) as T;
  // Private delivery can add W/ during compression. Blob compares the quoted
  // object tag returned by head()/put(), without the HTTP delivery prefix.
  const etag = result.blob.etag.replace(/^W\/(?=")/, '');
  return { value, etag };
}

export async function savePrivate(path: string, value: unknown, etag?: string, temporary = false) {
  const body = JSON.stringify(value);
  if (Buffer.byteLength(body) > 8 * 1024 * 1024) throw new Error('Workspace capacity reached');
  await put(path, body, {
    access: 'private',
    addRandomSuffix: false,
    contentType: 'application/json',
    ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
    ...(temporary || process.env.VERCEL_ENV === 'preview' ? { ttlDays: 1 } : {}),
    abortSignal: AbortSignal.timeout(5000),
  });
}

export function collision(e: unknown) {
  return (
    e instanceof BlobPreconditionFailedError || (e instanceof Error && /already exists/i.test(e.message))
  );
}
