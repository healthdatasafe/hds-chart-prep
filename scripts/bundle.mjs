/** Bundles with esbuild: dist/worker.min.js for hosts without a bundler, dist/smoke.js for the smoke page. */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { isMain } from './check-core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** A minified ES module; `outfile` none: returned, not written. */
export async function bundle (entry, outfile) {
  const r = await build({
    ...(typeof entry === 'string' ? { entryPoints: [join(ROOT, entry)] } : { stdin: { ...entry, resolveDir: ROOT, loader: 'ts' } }),
    bundle: true,
    format: 'esm',
    legalComments: 'none',
    minify: true,
    target: 'es2022',
    platform: 'browser',
    metafile: true,
    write: outfile !== undefined,
    outfile: outfile === undefined ? undefined : join(ROOT, outfile),
    logLevel: 'warning'
  });
  const outside = Object.values(r.metafile.inputs).flatMap((i) => i.imports).filter((i) => i.external === true);
  if (outside.length > 0) throw new Error(`imports outside the bundle: ${outside.map((i) => i.path).join()}`);
  return r;
}

if (isMain(import.meta.url)) {
  await bundle('src/worker.ts', 'dist/worker.min.js');
  await bundle('smoke/main.js', 'dist/smoke.js');
  console.log('dist/worker.min.js, dist/smoke.js');
}
