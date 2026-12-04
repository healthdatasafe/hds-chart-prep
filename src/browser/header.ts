/** What a picture file says of itself in its first bytes. No decoding. */

export type FileType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'unknown';

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

/** By the first bytes, never by the name or the declared type. */
export function sniffType (b: Uint8Array): FileType {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(b, 4, 4) === 'ftyp' && /^(hei[cxms]|hev[cx]|mif1|msf1)$/.test(ascii(b, 8, 4))) return 'image/heic';
  return 'unknown';
}

/** The stored size (before the orientation tag) and the tag, 1 to 8, 1 when there is none; what is not found is left out. */
export interface Header { width?: number; height?: number; orientation: number }

/** The orientation tag of an Exif block that starts at `at` (its TIFF header). */
function exifOrientation (v: DataView, at: number, end: number): number | null {
  if (at + 8 > end) return null;
  const little = v.getUint16(at) === 0x4949;
  const dir = at + v.getUint32(at + 4, little);
  if (dir + 2 > end) return null;
  const n = v.getUint16(dir, little);
  for (let k = 0; k < n; k++) {
    const e = dir + 2 + k * 12;
    if (e + 12 > end) return null;
    if (v.getUint16(e, little) === 0x0112) { const o = v.getUint16(e + 8, little); return o >= 1 && o <= 8 ? o : null; }
  }
  return null;
}

export function readHeader (b: Uint8Array): Header {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (sniffType(b) === 'image/png') return b.length < 24 ? { orientation: 1 } : { width: v.getUint32(16), height: v.getUint32(20), orientation: 1 };
  const out: Header = { orientation: 1 };
  if (sniffType(b) !== 'image/jpeg') return out;
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0xda) break;
    const size = v.getUint16(at + 2); const end = Math.min(b.length, at + 2 + size);
    if (marker === 0xe1 && ascii(b, at + 4, 4) === 'Exif') out.orientation = exifOrientation(v, at + 10, end) ?? out.orientation;
    // start of frame, every coding; c4, c8 and cc are other tables
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && at + 9 <= b.length) { out.height = v.getUint16(at + 5); out.width = v.getUint16(at + 7); }
    at += 2 + size;
  }
  return out;
}
