import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import jpeg from 'jpeg-js';
import { DecodeRefused, NATIVE_PIXELS, decodeForCheck, decodeSize, reportOfRefusal, taggedPixel } from '../src/browser/decode.ts';
import { readHeader, sniffType } from '../src/browser/header.ts';
import { blank } from './helpers/degrade.ts';
import { fixture, FIXTURES, fixturePath, isPng, privateTest } from './helpers/decode.ts';

const file = (name: string): Uint8Array => new Uint8Array(readFileSync(fixturePath(name)));
const bytes = (...parts: Array<number[] | string>): Uint8Array => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

/** A JPEG with an Exif block saying `orientation`. */
function tagged (orientation: number, little: boolean, w = 40, h = 30): Uint8Array {
  const raw = new Uint8Array(jpeg.encode({ width: w, height: h, data: blank(w, h).data }, 80).data);
  const two = (v: number): number[] => (little ? [v, 0] : [0, v]); const four = (v: number): number[] => (little ? [v, 0, 0, 0] : [0, 0, 0, v]);
  const tiff = bytes(little ? 'II' : 'MM', two(42), four(8), two(1), little ? [0x12, 0x01] : [0x01, 0x12], two(3), four(1), two(orientation), [0, 0], four(0));
  const exif = bytes('Exif', [0, 0], [...tiff]);
  return bytes([0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2], [...exif], [...raw.subarray(2)]);
}

privateTest('the type comes from the first bytes', () => {
  assert.deepEqual(FIXTURES.map((f) => sniffType(file(f))), FIXTURES.map((f) => (isPng(f) ? 'image/png' : 'image/jpeg')));
  assert.equal(sniffType(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')), 'image/webp');
  for (const brand of ['heic', 'heix', 'hevc', 'mif1']) assert.equal(sniffType(bytes([0, 0, 0, 24], 'ftyp', brand)), 'image/heic');
  assert.equal(sniffType(bytes([0, 0, 0, 24], 'ftyp', 'mp42')), 'unknown');
  assert.equal(sniffType(new Uint8Array(0)), 'unknown');
});

privateTest('size and orientation from the header', () => {
  for (const f of FIXTURES) { const { width, height } = fixture(f); assert.deepEqual(readHeader(file(f)), { width, height, orientation: 1 }, f); }
  for (const little of [true, false]) for (let o = 1; o <= 8; o++) assert.deepEqual(readHeader(tagged(o, little)), { width: 40, height: 30, orientation: o });
  assert.equal(readHeader(tagged(9, true)).orientation, 1);
});

test('a header cut anywhere never throws', () => {
  for (const b of [tagged(6, true), bytes([0x89], 'PNG', [13, 10, 26, 10, 0, 0, 0, 13], 'IHDR', [0, 0, 9, 36, 0, 0, 6, 118, 8, 2, 0, 0, 0])]) for (let n = 0; n < Math.min(b.length, 200); n++) assert.ok(readHeader(b.slice(0, n)).orientation >= 1);
});

test('the picture that tells whether a browser applies the tag', () => {
  assert.deepEqual(readHeader(taggedPixel()), { width: 2, height: 1, orientation: 6 });
  const d = jpeg.decode(taggedPixel(), { useTArray: true });
  assert.deepEqual([d.width, d.height], [2, 1]);
});

test('what is refused before any decoding', async () => {
  const refuse = async (b: Uint8Array, options = {}): Promise<string> => {
    const e = await decodeForCheck(new Blob([b as Uint8Array<ArrayBuffer>]), options).then(() => null, (x) => x);
    assert.ok(e instanceof DecodeRefused, String(e));
    return `${e.code} ${e.why}`;
  };
  assert.equal(await refuse(bytes('hello')), 'decode-unsupported type');
  assert.equal(await refuse(bytes([0, 0, 0, 24], 'ftypheic')), 'decode-unsupported heic');
  assert.equal(await refuse(tagged(2, true)), 'decode-unsupported mirrored');
  assert.equal(await refuse(tagged(7, false)), 'decode-unsupported mirrored');
  assert.equal(await refuse(tagged(1, false), { maxPixels: 1000 }), 'decode-too-large megapixels');
  // no decoder in this runtime: the same refusal as a picture that cannot be opened
  assert.equal(await refuse(tagged(1, false)), 'decode-failed undefined');
});

/** The decoder with stand-ins for the browser's, loaded anew: it asks once whether the tag is applied. `applies`: whether this browser does. */
async function decoder (applies: boolean, width: number, height: number): Promise<typeof decodeForCheck> {
  const g = globalThis as unknown as Record<string, unknown>;
  g.createImageBitmap = async (b: Blob) => (b.size < 500 ? (applies ? { width: 1, height: 2, close () {} } : { width: 2, height: 1, close () {} }) : { width, height, close () {} });
  g.OffscreenCanvas = class { width: number; height: number; constructor (w: number, h: number) { this.width = w; this.height = h; } getContext (): unknown { return { canvas: this, drawImage () {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) }; } };
  const module = `../src/browser/decode.ts?${applies}-${width}`;
  return (await import(module) as { decodeForCheck: typeof decodeForCheck }).decodeForCheck;
}

test('a browser that leaves the tag out is found out, upside down too; a picture without a tag is read', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  try {
    const file = (o: number): Blob => new Blob([tagged(o, true, 400, 300) as Uint8Array<ArrayBuffer>]);
    const no = await decoder(false, 400, 300);
    await assert.rejects(no(file(3)), { name: 'DecodeRefused', code: 'decode-failed' });
    assert.equal((await no(file(1))).picture.width, 400);
    const yes = await decoder(true, 400, 300);
    assert.deepEqual((await yes(file(3))).picture, { width: 400, height: 300, exifOrientation: 3 });
  } finally { delete g.createImageBitmap; delete g.OffscreenCanvas; }
});

test('the full picture is scaled to what is asked, 24 megapixels by default', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  try {
    const decode = await decoder(true, 8000, 6000);
    const { full, raster, picture } = await decode(new Blob([tagged(1, true, 400, 300) as Uint8Array<ArrayBuffer>]));
    assert.deepEqual([raster.width, raster.height, picture.width], [3400, 2550, 8000]);
    for (const [options, width, height] of [[undefined, 5657, 4243], [{ maxPixels: 3e6 }, 2000, 1500], [{ maxPixels: 1e9 }, 8000, 6000]] as const) {
      const f = await full(options);
      assert.deepEqual([f.raster.width, f.raster.height, f.raster.data.length, f.picture.width], [width, height, width * height * 4, 8000]);
    }
  } finally { delete g.createImageBitmap; delete g.OffscreenCanvas; }
});

test('the size a picture is decoded to: its own, or twice the work size, never the work size', () => {
  const size = (w: number, h: number, side?: number, most?: number): number[] => { const s = decodeSize(w, h, side, most); return [s.width, s.height]; };
  assert.deepEqual(size(2200, 1650), [2200, 1650]);
  assert.deepEqual(size(1000, 700), [1000, 700]);
  assert.deepEqual(size(3400, 3400), [3400, 3400]);
  assert.deepEqual(size(4032, 3024), [4032, 3024], '12 megapixels: whole');
  assert.deepEqual(size(3072, 4080), [3072, 4080]);
  assert.deepEqual(size(12000, 100), [12000, 100], 'a long side alone is no reason');
  assert.deepEqual(size(5712, 4284), [3400, 2550], '24 megapixels');
  assert.deepEqual(size(4284, 5712), [2550, 3400]);
  assert.deepEqual(size(8000, 6000), [3400, 2550]);
  assert.deepEqual(size(4032, 3024, 1700, 0), [3400, 2550]);
  assert.deepEqual(size(5712, 4284, 1000), [2000, 1500]);
  assert.deepEqual(size(5712, 4284, 100000), [5712, 4284]);
  for (const [w, h] of [[3401, 3401], [3700, 3600], [4100, 3200], [5000, 5000], [7000, 2000], [9999, 7777]]) {
    const [a, b] = size(w, h);
    assert.ok(Math.max(a, b) >= 3400 && a * b <= Math.max(NATIVE_PIXELS, 3400 * 3400), `${w}x${h}: ${a}x${b}`);
  }
});

test('what the decoder gives the worker: a 12-megapixel picture whole, a 24-megapixel one at 3400', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  try {
    for (const [w, h, ww, wh] of [[4032, 3024, 4032, 3024], [5712, 4284, 3400, 2550], [1500, 1000, 1500, 1000]]) {
      const decode = await decoder(true, w, h);
      const { raster } = await decode(new Blob([tagged(1, true, 400, 300) as Uint8Array<ArrayBuffer>]));
      assert.deepEqual([raster.width, raster.height, raster.data.length], [ww, wh, ww * wh * 4]);
    }
  } finally { delete g.createImageBitmap; delete g.OffscreenCanvas; }
});

test('the report of a refused file', () => {
  for (const [code, why] of [['decode-failed', undefined], ['decode-unsupported', 'heic'], ['decode-too-large', 'megapixels']] as const) {
    const r = reportOfRefusal(new DecodeRefused(code, why));
    assert.deepEqual([r.verdict, r.grid, r.messages], ['block', 'not-run', [{ code }]]);
    const c = r.checks.find((x) => x.code === code);
    assert.deepEqual([c?.basis, c?.detail], ['certain', why]);
    assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  }
});
