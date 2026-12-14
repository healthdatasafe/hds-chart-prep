/** The smoke page: decode, check in the worker, reprocess in the worker, draw. Prints SMOKE_OK or SMOKE_FAIL with numbers. */
import { DecodeRefused, decodeForCheck, finishReprocessed, rasterOf, reportOfRefusal, sha256Of } from '../src/browser/index.ts';
import { checkPicture, createClient } from '../src/client.ts';
import { messageFor } from '../src/messages/index.ts';
import { checkLattice, checkMesh } from '../src/index.ts';
import { STATES, drawChart, pictureOf } from '../src/testing/index.ts';

const $ = (id) => document.getElementById(id);
const log = (t) => { $('log').textContent += `${t}\n`; };
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
let made = 0;
const client = createClient(() => { made++; return new Worker('../dist/worker.min.js', { type: 'module' }); });

function toBlob (image, type, quality) {
  const c = new OffscreenCanvas(image.width, image.height);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.width * image.height * 4), image.width, image.height), 0, 0);
  return c.convertToBlob({ type, quality });
}

/** The drawn chart as a file, turned by `deg` in the page. */
async function drawn (deg, width = 2200) {
  const { image } = drawChart({ width });
  const c = new OffscreenCanvas(image.width, image.height);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data.buffer), image.width, image.height), 0, 0);
  const t = deg * Math.PI / 180;
  const W = Math.ceil(Math.abs(image.width * Math.cos(t)) + Math.abs(image.height * Math.sin(t))); const H = Math.ceil(Math.abs(image.width * Math.sin(t)) + Math.abs(image.height * Math.cos(t)));
  const out = new OffscreenCanvas(W, H); const ctx = out.getContext('2d');
  ctx.fillStyle = '#b9a88f'; ctx.fillRect(0, 0, W, H);
  ctx.translate(W / 2, H / 2); ctx.rotate(t); ctx.drawImage(c, -image.width / 2, -image.height / 2);
  return out.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
}

/** The same JPEG with an orientation tag. */
async function tagged (blob, orientation) {
  const b = new Uint8Array(await blob.arrayBuffer());
  const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0];
  return new Blob([b.slice(0, 2), new Uint8Array(exif), b.slice(2)], { type: 'image/jpeg' });
}

async function show (blob, mesh, image) {
  const b = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const c = $('found'); c.width = Math.min(1400, b.width); c.height = Math.round(b.height * c.width / b.width);
  const ctx = c.getContext('2d'); ctx.drawImage(b, 0, 0, c.width, c.height); b.close();
  if (mesh !== undefined) {
    ctx.strokeStyle = '#e0115f'; ctx.lineWidth = 1.5; ctx.beginPath();
    const at = ([x, y]) => [x * c.width, y * c.height];
    for (const row of mesh.nodes) row.forEach((p, i) => (i === 0 ? ctx.moveTo(...at(p)) : ctx.lineTo(...at(p))));
    mesh.nodes[0].forEach((_, k) => mesh.nodes.forEach((row, r) => (r === 0 ? ctx.moveTo(...at(row[k])) : ctx.lineTo(...at(row[k])))));
    ctx.stroke();
  }
  const d = $('done');
  if (image === undefined) { d.width = d.height = 1; return; }
  d.width = image.width; d.height = image.height;
  d.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
}

/** One file through everything a host does; numbers only. */
async function run (blob, { draw = true, budgetMs = 20000, reprocess = true } = {}) {
  const ms = {}; let t = performance.now();
  const lap = (k) => { ms[k] = performance.now() - t; t = performance.now(); };
  let decoded;
  try { decoded = await decodeForCheck(blob, { fingerprint: isSecureContext }); } catch (e) {
    if (!(e instanceof DecodeRefused)) throw e;
    const report = reportOfRefusal(e);
    return { verdict: report.verdict, codes: report.messages.map((m) => m.code), why: e.why, ms: round(ms) };
  }
  lap('decode');
  const workBytes = decoded.raster.data.byteLength;
  const { report, mesh, cells } = await client.check(decoded.raster, { picture: decoded.picture, decoder: 'canvas', budgetMs });
  lap('check');
  const out = { picture: `${decoded.picture.width}x${decoded.picture.height}`, exif: decoded.picture.exifOrientation ?? 1, workBytes, verdict: report.verdict, turns: report.turns, codes: report.messages.map((m) => m.code), messages: report.messages.map((m) => messageFor(m.code, 'en', m.params)), orientation: report.orientation, quality: report.quality, pxPerColumn: report.pxPerColumn, prefill: cells?.prefill, filled: cells?.cells.filter((c) => c.prefill !== undefined).length, blur: report.checks.find((c) => c.code === 'blurred')?.value, inside: round(report.ms) };
  let image;
  if (mesh !== undefined && reprocess) {
    const full = await decoded.full();
    lap('full');
    out.fullBytes = full.raster.data.byteLength; out.meshFits = checkMesh(mesh, full.raster, { sha256: mesh.picture.sha256 });
    const done = await client.reprocess({ ...full.raster, picture: full.picture }, mesh);
    lap('reprocess');
    image = done.image;
    const { blob: jpeg, json } = await finishReprocessed(done);
    const payload = JSON.parse(await json.text()); out.jsonBytes = json.size;
    lap('finish');
    const again = await decodeForCheck(jpeg, { workSide: 100000 });
    t = performance.now();
    const sha256 = await sha256Of(jpeg);
    out.lattice = checkLattice(payload, { ...again.raster, channels: 4, data: new Uint8Array(again.raster.data.buffer) }, { sha256 });
    lap('checkLattice');
    out.reprocessed = `${image.width}x${image.height}`; out.jpegBytes = jpeg.size;
  }
  out.ms = round(ms);
  if (draw) await show(blob, mesh, image);
  return out;
}

async function builtIn () {
  $('log').textContent = '';
  const results = {}; const bad = [];
  const want = async (name, blob, ok) => {
    const r = await run(blob); results[name] = r;
    log(`${name}: ${JSON.stringify(r)}`);
    if (!ok(r)) bad.push(name);
  };
  const located = (via) => (r) => r.verdict === 'ok' && r.lattice === 'ok' && r.orientation.via === via && r.meshFits === 'same';
  await want('drawn', await drawn(0), located('plain'));
  await want('drawn at 90', await drawn(90), located('plain'));
  await want('drawn at 25', await drawn(25), (r) => r.lattice === 'ok' && r.orientation.via === 'pre-rotation');
  // whole to the worker, which shrinks it: no canvas scales to the work size
  await want('drawn, 12 megapixels', await drawn(0, 4200), (r) => located('plain')(r) && Number(r.reprocessed.split('x')[0]) === 4000 && r.workBytes === 4 * r.picture.split('x').map(Number).reduce((a, b) => a * b, 1));
  await want('drawn, tagged 6', await tagged(await drawn(270), 6), (r) => located('plain')(r) && r.exif === 6 && r.turns === 0);
  await want('drawn, mirrored', await tagged(await drawn(0), 2), (r) => r.codes[0] === 'decode-unsupported' && r.why === 'mirrored');
  await want('blank', await toBlob({ width: 800, height: 600, data: new Uint8ClampedArray(800 * 600 * 4).fill(255) }, 'image/png'), (r) => r.verdict === 'block' && r.lattice === undefined);
  await want('not a picture', new Blob(['hello']), (r) => r.codes[0] === 'decode-unsupported');
  await want('a broken picture', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0])]), (r) => r.codes[0] === 'decode-failed');
  // a canvas the host has, its file made from it
  const c = new OffscreenCanvas(2200, 10); const { image } = drawChart(); c.width = image.width; c.height = image.height;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data.buffer), image.width, image.height), 0, 0);
  const sha256 = await sha256Of(await c.convertToBlob({ type: 'image/jpeg', quality: 0.88 }));
  const { status, mesh } = await checkPicture(client, c, { sha256, budgetMs: 20000 });
  const made2 = await client.reprocess(rasterOf(c, { sha256 }), mesh); const small = await finishReprocessed(made2, { maxBytes: 1000 }); const whole = await finishReprocessed(made2, { maxBytes: 4e6 });
  results['from a canvas'] = { status, own: mesh.picture.sha256 === sha256, small: small.payload.kind, whole: whole.payload.kind, bytes: whole.blob?.size, sha: whole.blob !== undefined && whole.payload.picture.sha256 === await sha256Of(whole.blob) };
  log(`from a canvas: ${JSON.stringify(results['from a canvas'])}`);
  if (status !== 'ok' || mesh.picture.sha256 !== sha256 || small.payload.kind !== 'hds-chart-mesh' || !results['from a canvas'].sha) bad.push('from a canvas');
  for (const [state, want] of Object.entries(STATES)) {
    const r = await checkPicture(client, pictureOf(state), { budgetMs: 20000 });
    log(`state ${state}: ${r.status} ${r.codes.join()}`);
    if (r.status !== want.status || r.codes.join() !== want.codes.join()) bad.push(`state ${state}`);
  }
  let names = [];
  try { names = await (await fetch('../fixtures.json')).json(); } catch { /* none served */ }
  for (const n of names) await want(n, await (await fetch(`../tests/private/${n}`)).blob(), located('plain'));
  const line = `${bad.length === 0 ? 'SMOKE_OK' : `SMOKE_FAIL ${bad.join()}`} ${JSON.stringify({ workers: made, agent: navigator.userAgent, results })}`;
  console.log(line);
  log(line.slice(0, 80));
  document.title = bad.length === 0 ? 'SMOKE_OK' : 'SMOKE_FAIL';
  if ($('send').checked) await send(line);
}

/** Posts a line to the server's report, and says on the page what came of it. */
async function send (body) {
  try {
    const r = await fetch(new URL('../report', location.href), { method: 'POST', body });
    log(`report sent (${r.status}${r.ok ? '' : ` ${await r.text()}`}), ${body.length} characters`);
  } catch (e) { log(`report not sent: ${e?.message ?? e}`); }
}

/** A run that throws still reports, with what it logged so far. */
async function failed (e) {
  document.title = 'SMOKE_FAIL'; log(String(e?.stack ?? e)); console.error(e);
  if ($('send').checked) await send(`SMOKE_ERROR ${JSON.stringify({ agent: navigator.userAgent, error: String(e?.stack ?? e), log: $('log').textContent.slice(-4000) })}`);
}

async function folder (files) {
  const counts = {}; const add = (k) => { counts[k] = (counts[k] ?? 0) + 1; }; const times = [];
  for (const f of files) {
    if (!/\.(jpe?g|png)$/i.test(f.name)) continue;
    try { const r = await run(f, { draw: false, reprocess: false }); add(`${r.verdict}: ${r.codes.join('+')}`); times.push(r.ms.check ?? 0); } catch (e) { add(`error: ${e.name}`); }
  }
  times.sort((a, b) => a - b);
  log(`folder ${JSON.stringify({ n: times.length, counts, checkMs: { p50: times[times.length >> 1], p95: times[Math.floor(times.length * 0.95)] } })}`);
}

$('file').addEventListener('change', async () => { const [f] = $('file').files; if (f === undefined) return; $('log').textContent = ''; log(JSON.stringify(await run(f), null, 1)); });
$('folder').addEventListener('change', () => folder($('folder').files));
$('self').addEventListener('click', () => builtIn().catch(failed));
const query = new URLSearchParams(location.search);
// ?send ticks the box, so the page shows it will send
if (query.has('send')) $('send').checked = true;
if (query.has('auto')) builtIn().catch(failed);
else $('log').textContent = 'ready\n';
