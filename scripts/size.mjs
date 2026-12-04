/** The size of what a host loads, against its budget (gzip, kB of 1000 bytes). */
import { gzipSync } from 'node:zlib';
import { bundle } from './bundle.mjs';

const code = (contents) => ({ contents });
const PARTS = [
  ['worker', 'src/worker.ts', 21.5],
  ['client and decode', code("export * from './src/client.ts'; export * from './src/browser/index.ts';"), 5.5],
  ['client alone', code("export { createClient } from './src/client.ts';"), null],
  ['decode alone, no report', code("export { decodeForCheck, DecodeRefused } from './src/browser/decode.ts';"), null],
  ['messages, en', code("export { en } from './src/messages/en.ts';"), 2],
  ['messages, fr', code("export { fr } from './src/messages/fr.ts';"), 2],
  ['messages, pt-BR', code("export { ptBR } from './src/messages/pt-BR.ts';"), 2]
];
let over = 0;
for (const [name, entry, budget] of PARTS) {
  const { outputFiles: [out], metafile } = await bundle(entry);
  if (Object.keys(metafile.inputs).some((f) => f.includes('src/testing/'))) { console.log(`${name}: holds src/testing`); over++; }
  const gz = gzipSync(out.contents, { level: 9 }).length;
  const bad = budget !== null && gz > budget * 1000;
  if (bad) over++;
  console.log(`${name}: ${out.contents.length} B minified, ${gz} B gzip${budget === null ? '' : ` of ${budget * 1000}`}${bad ? '  OVER' : ''}`);
}
process.exit(over === 0 ? 0 : 1);
