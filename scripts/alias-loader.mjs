import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.cwd();

function resolveCandidate(base) {
  const tries = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, path.join(base, 'index.ts'), path.join(base, 'index.js')];
  for (const t of tries) {
    if (fs.existsSync(t) && fs.statSync(t).isFile()) return t;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  let candidate = null;
  if (specifier.startsWith('@/')) {
    candidate = resolveCandidate(path.join(root, 'src', specifier.slice(2)));
  } else if (specifier.startsWith('.') && context.parentURL) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const target = path.resolve(parentDir, specifier);
    if (!path.extname(target)) candidate = resolveCandidate(target);
    else if (fs.existsSync(target)) candidate = target;
  }
  if (candidate) return { url: pathToFileURL(candidate).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
