/**
 * Serves the smoke page (after `npm run bundle`). 127.0.0.1, first free port from 5700.
 *   PORT=5710 node scripts/serve.mjs              a given port
 *   SERVE_EXIT_AFTER=60 node scripts/serve.mjs    stops by itself after 60 s
 *   HOST=0.0.0.0 TOKEN=<random> TLS_DIR=<folder with key.pem and cert.pem> node scripts/serve.mjs
 *       for a phone: only under /<token>/, over HTTPS (a plain-HTTP page may run without its compiler)
 * The page may POST its numbers to report (?send, or its "send" box); they are printed here as `report <line>`, nothing is
 * written, and the page says "report sent (<status>)" or why not. A request not served is printed as `unrouted <method> <path>`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
const FIXTURES = join(ROOT, 'tests', 'private');
const ALLOWED = [join(ROOT, 'smoke'), join(ROOT, 'dist'), FIXTURES];
const { HOST = '127.0.0.1', TOKEN, TLS_DIR, PORT, SERVE_EXIT_AFTER } = process.env;
if (HOST !== '127.0.0.1' && !TOKEN) throw new Error('a HOST other than 127.0.0.1 needs a TOKEN');
const PREFIX = TOKEN ? `/${TOKEN}` : '';
const tls = TLS_DIR ? { key: readFileSync(join(TLS_DIR, 'key.pem')), cert: readFileSync(join(TLS_DIR, 'cert.pem')) } : null;

function fixtures () { try { return readdirSync(FIXTURES).filter((f) => /\.(png|jpg)$/.test(f)); } catch { return []; } }

const REPORT_MAX = 2e6;

async function handle (req, res) {
  const end = (code, body = '', type = 'text/plain') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  const { pathname, search } = new URL(req.url ?? '/', 'http://x');
  // method and path only: a request that goes astray shows here, its body never does
  const unrouted = (code) => { console.log(`unrouted ${req.method} ${pathname} ${code}`); end(code); };
  if (!pathname.startsWith(`${PREFIX}/`)) return unrouted(404);
  const path = pathname.slice(PREFIX.length);
  if (req.method === 'POST' && path === '/report') {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > REPORT_MAX) { console.log(`report refused: over ${REPORT_MAX} characters`); return end(413, 'too long'); }
    }
    console.log(`report ${body}`);
    return end(200, 'ok');
  }
  if (req.method !== 'GET') return unrouted(405);
  // the query (?auto, ?send) goes with the redirect
  if (['/', '/smoke', '/smoke/'].includes(path)) { res.writeHead(302, { location: `${PREFIX}/smoke/index.html${search}` }); return res.end(); }
  if (path === '/fixtures.json') return end(200, JSON.stringify(fixtures()), TYPES['.json']);
  let file;
  try { file = normalize(join(ROOT, decodeURIComponent(path))); } catch { return end(400); }
  if (!ALLOWED.some((a) => file.startsWith(a + sep))) return unrouted(404);
  try { end(200, await readFile(file), TYPES[extname(file)] ?? 'application/octet-stream'); } catch { unrouted(404); }
}

/** A request that fails (a phone dropping the connection mid-report) is logged, it does not stop the server. */
function handled (req, res) {
  handle(req, res).catch((e) => { console.log(`failed ${req.method} ${req.url?.split('?')[0]}: ${e.message}`); if (!res.headersSent) { res.writeHead(500); res.end(); } });
}

const server = tls === null ? createServer(handled) : createTlsServer(tls, handled);
function listen (port) {
  server.once('error', (e) => { if (e.code === 'EADDRINUSE' && PORT === undefined) listen(port + 1); else throw e; });
  server.listen(port, HOST, () => {
    const page = `${tls === null ? 'http' : 'https'}://${HOST}:${server.address().port}${PREFIX}/smoke/index.html`;
    console.log(page);
    console.log(`${page}?auto&send   runs at once and sends its numbers here`);
  });
}
listen(Number(PORT ?? 5700));
if (SERVE_EXIT_AFTER !== undefined) setTimeout(() => { server.close(); server.closeAllConnections(); }, Number(SERVE_EXIT_AFTER) * 1000);
