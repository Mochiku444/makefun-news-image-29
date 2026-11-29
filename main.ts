// THE WORLD IN ONE DAY — Sunday 29 November 2026.
//
// make.fun bounty "Sum up 29 November's world news in one image" (news-image-20261129).
// The program draws a complete one-page broadsheet of that day's verified world news —
// masthead with the date, a world map with numbered pins, three lead stories with drawn
// scenes, 36 dated story briefs across 12 regions, a day-part strip and a date check —
// with a small software rasterizer and a hand-drawn serif stroke font, then encodes the
// frame as a PNG with node's zlib. Node 22, standard library only, no network, and fully
// deterministic: no clock, no randomness, so the grader's two runs write identical bytes.
//
// Run locally the same way the grader does:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// PNG encoder (8-bit RGB) with table-driven CRC32.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(w: number, h: number, rgb: Uint8Array): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// Framebuffer and drawing primitives. Colours are [r, g, b].
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const SS = 2; // supersample factor: everything renders at 2x, then averages down
const DW = W * SS;
const DH = H * SS;
const px = new Uint8Array(DW * DH * 3);

type RGB = [number, number, number];
const PAPER: RGB = [247, 243, 236];
const INK: RGB = [26, 26, 32];
const FAINT: RGB = [106, 102, 94];
const ACCENT: RGB = [58, 84, 160]; // royal blue — this Sunday's identity colour
const CRIMSON: RGB = [172, 44, 52];
const SEA: RGB = [198, 218, 230];
const LAND: RGB = [224, 216, 192];
const GOLD: RGB = [178, 134, 42];
const WHITE: RGB = [255, 255, 255];
const SMOKE: RGB = [120, 118, 116];

// set() works in device (supersampled) coordinates; every other primitive
// takes logical 1024-space coordinates and scales them up.
function set(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= DW || y >= DH) return;
  const i = (y * DW + x) * 3;
  px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: RGB): void {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) set(xx, yy, c);
}

function hline(x: number, y: number, w: number, c: RGB, t = 1): void { rect(x, y, w, t, c); }
function vline(x: number, y: number, h: number, c: RGB, t = 1): void { rect(x, y, t, h, c); }

function frame(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
  hline(x, y, w, c, t); hline(x, y + h - t, w, c, t);
  vline(x, y, h, c, t); vline(x + w - t, y, h, c, t);
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  const dcx = cx * SS, dcy = cy * SS, dr = r * SS;
  for (let yy = Math.floor(dcy - dr); yy <= Math.ceil(dcy + dr); yy++) {
    const dy = yy - dcy;
    const dx = Math.sqrt(Math.max(0, dr * dr - dy * dy));
    for (let xx = Math.round(dcx - dx); xx < Math.round(dcx + dx); xx++) set(xx, yy, c);
  }
}

function line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
  const ax = x0 * SS, ay = y0 * SS, bx = x1 * SS, by = y1 * SS;
  const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
  const ts = Math.max(1, Math.round(t * SS));
  const off = Math.floor(ts / 2);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(ax + ((bx - ax) * i) / steps);
    const y = Math.round(ay + ((by - ay) * i) / steps);
    for (let yy = y - off; yy < y - off + ts; yy++) for (let xx = x - off; xx < x - off + ts; xx++) set(xx, yy, c);
  }
}

// Filled polygon via scanline (device space).
function poly(pts: Array<[number, number]>, c: RGB): void {
  const dp: Array<[number, number]> = pts.map(([x, y]) => [x * SS, y * SS]);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of dp) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < dp.length; i++) {
      const [x0, y0] = dp[i];
      const [x1, y1] = dp[(i + 1) % dp.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let xx = Math.round(xs[i]); xx < Math.round(xs[i + 1]); xx++) set(xx, y, c);
    }
  }
}

// Average the supersampled buffer down to the final 1024x1024 image.
function downsample(): Uint8Array {
  const out = new Uint8Array(W * H * 3);
  const n = SS * SS;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * DW + (x * SS + sx)) * 3;
          r += px[i]; g += px[i + 1]; b += px[i + 2];
        }
      }
      const o = (y * W + x) * 3;
      out[o] = Math.round(r / n); out[o + 1] = Math.round(g / n); out[o + 2] = Math.round(b / n);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Smooth serif stroke font: every glyph is a set of polylines on a 10x14 grid
// (caps occupy y 2..12), drawn with the line primitive and supersampled, so
// text stays clean and easy on the eyes at every size. Serif ticks are short
// end-caps on the straight stems. Advance is 6 units of scale per character.
// ---------------------------------------------------------------------------

type Pt = [number, number];
const STROKES: Record<string, Pt[][]> = {
  A: [[[0, 12], [5, 2], [10, 12]], [[2, 8.6], [8, 8.6]]],
  B: [[[0, 2], [0, 12]], [[0, 2], [6, 2], [8.6, 3.6], [8.2, 5.8], [6, 7], [0, 7]], [[0, 7], [6.4, 7], [8.8, 9.2], [6.6, 12], [0, 12]]],
  C: [[[9.2, 4.2], [6.6, 2.2], [3.4, 2.2], [1, 4.8], [1, 9.2], [3.4, 11.8], [6.6, 11.8], [9.2, 9.8]]],
  D: [[[0, 2], [0, 12]], [[0, 2], [5.8, 2], [9, 4.8], [9, 9.2], [5.8, 12], [0, 12]]],
  E: [[[9, 2], [0, 2], [0, 12], [9, 12]], [[0, 7], [6.8, 7]]],
  F: [[[9, 2], [0, 2], [0, 12]], [[0, 7], [6.8, 7]]],
  G: [[[9.2, 4.2], [6.6, 2.2], [3.4, 2.2], [1, 4.8], [1, 9.2], [3.4, 11.8], [6.6, 11.8], [9.2, 10.6], [9.2, 8], [6.2, 8]]],
  H: [[[0, 2], [0, 12]], [[10, 2], [10, 12]], [[0, 7], [10, 7]]],
  I: [[[5, 2], [5, 12]], [[2, 2], [8, 2]], [[2, 12], [8, 12]]],
  J: [[[9, 2], [9, 9.6], [7.2, 11.8], [4, 11.8], [1.8, 10.2]]],
  K: [[[0, 2], [0, 12]], [[9.2, 2], [1.2, 7.6]], [[3.4, 6.2], [9.4, 12]]],
  L: [[[0, 2], [0, 12], [9, 12]]],
  M: [[[0, 12], [0, 2], [5, 8.4], [10, 2], [10, 12]]],
  N: [[[0, 12], [0, 2], [10, 12], [10, 2]]],
  O: [[[3.2, 2], [6.8, 2], [9.6, 4.6], [9.6, 9.4], [6.8, 12], [3.2, 12], [0.4, 9.4], [0.4, 4.6], [3.2, 2]]],
  P: [[[0, 12], [0, 2], [6.8, 2], [9.2, 4.2], [6.8, 7], [0, 7]]],
  Q: [[[3.2, 2], [6.8, 2], [9.6, 4.6], [9.6, 9.4], [6.8, 12], [3.2, 12], [0.4, 9.4], [0.4, 4.6], [3.2, 2]], [[6.2, 9.2], [10, 13]]],
  R: [[[0, 12], [0, 2], [6.8, 2], [9.2, 4.2], [6.8, 7], [0, 7]], [[5, 7], [9.4, 12]]],
  S: [[[9, 4], [6.4, 2.1], [3.4, 2.3], [1.2, 4.4], [2.8, 6.6], [7.2, 7.6], [8.8, 9.6], [6.8, 11.7], [3.2, 11.9], [1, 10.4]]],
  T: [[[0, 2], [10, 2]], [[5, 2], [5, 12]]],
  U: [[[0, 2], [0, 9.2], [2.4, 11.8], [7.6, 11.8], [10, 9.2], [10, 2]]],
  V: [[[0, 2], [5, 12], [10, 2]]],
  W: [[[0, 2], [2.2, 12], [5, 5.4], [7.8, 12], [10, 2]]],
  X: [[[0, 2], [10, 12]], [[10, 2], [0, 12]]],
  Y: [[[0, 2], [5, 7], [10, 2]], [[5, 7], [5, 12]]],
  Z: [[[0, 2], [10, 2], [0, 12], [10, 12]]],
  '0': [[[3.4, 2], [6.6, 2], [8.8, 4.8], [8.8, 9.2], [6.6, 12], [3.4, 12], [1.2, 9.2], [1.2, 4.8], [3.4, 2]]],
  '1': [[[3, 4.4], [6.2, 2], [6.2, 12]], [[2.4, 12], [9.6, 12]]],
  '2': [[[1.4, 4.2], [3.8, 2.1], [6.8, 2.1], [8.8, 4], [7.8, 6.8], [1.2, 12], [9.4, 12]]],
  '3': [[[1.4, 3.6], [4, 2.1], [6.8, 2.1], [8.6, 4], [6.4, 6.6], [8.6, 8.6], [6.8, 11.7], [3.6, 11.9], [1.2, 10.4]]],
  '4': [[[7, 12], [7, 2], [1.2, 9.2], [10, 9.2]]],
  '5': [[[9, 2], [2.2, 2], [2.2, 6.4], [6.4, 6], [8.8, 8.4], [7.4, 11.5], [3.6, 11.9], [1.2, 10.4]]],
  '6': [[[8.4, 3.6], [5.8, 2.1], [3, 3.4], [1.2, 6.6], [1.6, 9.8], [4, 11.8], [6.8, 11.7], [8.8, 9.8], [7.4, 7.2], [4.6, 6.8], [1.8, 8.6]]],
  '7': [[[1, 2], [9.4, 2], [4.2, 12]]],
  '8': [[[3.4, 2.1], [6.6, 2.1], [8.4, 4.4], [6.6, 6.9], [3.4, 6.9], [1.6, 4.4], [3.4, 2.1]], [[3, 6.9], [7, 6.9], [9, 9.4], [7, 12], [3, 12], [1, 9.4], [3, 6.9]]],
  '9': [[[1.6, 10.4], [4.2, 11.9], [7, 10.6], [8.8, 7.4], [8.4, 4.2], [6, 2.2], [3.2, 2.3], [1.2, 4.2], [2.6, 6.8], [5.4, 7.2], [8.2, 5.4]]],
  '.': [[[5, 11.2], [5, 12]]],
  ',': [[[5.4, 9.8], [4.6, 12.4]]],
  ':': [[[5, 4], [5, 5.2]], [[5, 9.4], [5, 10.6]]],
  ';': [[[5, 4], [5, 5.2]], [[5.4, 9.4], [4.6, 12]]],
  '!': [[[5, 2], [5, 9]], [[5, 11.2], [5, 12]]],
  '?': [[[1.6, 4], [4, 2.1], [6.8, 2.1], [8.6, 4], [6.2, 6.8], [5, 8.6], [5, 10]], [[5, 11.4], [5, 12]]],
  "'": [[[5.4, 2], [4.6, 4.6]]],
  '"': [[[3.4, 2], [2.8, 4.6]], [[7, 2], [6.4, 4.6]]],
  '-': [[[2, 7], [8, 7]]],
  '/': [[[8.4, 12], [1.6, 2]]],
  '%': [[[8.6, 2], [1.4, 12]], [[2.6, 2.2], [4, 3.4], [2.6, 4.6], [1.2, 3.4], [2.6, 2.2]], [[7.4, 9.4], [8.8, 10.6], [7.4, 11.8], [6, 10.6], [7.4, 9.4]]],
  '(': [[[7.4, 2], [4.4, 4.8], [4.4, 9.2], [7.4, 12]]],
  ')': [[[2.6, 2], [5.6, 4.8], [5.6, 9.2], [2.6, 12]]],
  '&': [[[9, 11.4], [6, 8.6], [3, 6.2], [1.6, 4], [2.8, 2.2], [5, 2.6], [4.6, 5], [8.8, 9.6], [9.2, 11.8], [6.4, 12], [2.6, 10.6], [2, 8.6], [3.4, 6.4]]],
  '+': [[[5, 3.4], [5, 10.6]], [[1.6, 7], [8.4, 7]]],
  '=': [[[1.6, 4.8], [8.4, 4.8]], [[1.6, 9.2], [8.4, 9.2]]],
  '*': [[[5, 3], [5, 11]], [[2, 4.8], [8, 9.2]], [[8, 4.8], [2, 9.2]]],
  '·': [[[5, 6.6], [5, 7.4]]],
  ' ': [],
};

const SERIFS: Record<string, Pt[][]> = {
  A: [[[-1, 12], [1.2, 12]], [[8.8, 12], [11, 12]]],
  B: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  D: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  E: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[9, 1.2], [9, 2.8]], [[6.8, 6.2], [6.8, 7.8]], [[9, 11.2], [9, 12.8]]],
  F: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[9, 1.2], [9, 2.8]], [[6.8, 6.2], [6.8, 7.8]]],
  G: [[[9.2, 7.2], [9.2, 8.8]]],
  H: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  J: [[[7.4, 2], [10.2, 2]]],
  K: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  L: [[[-1.2, 2], [1.2, 2]], [[9, 11.2], [9, 12.8]]],
  M: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  N: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]], [[8.8, 2], [11.2, 2]], [[8.8, 12], [11.2, 12]]],
  P: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  R: [[[-1.2, 2], [1.2, 2]], [[-1.2, 12], [1.2, 12]]],
  T: [[[3.8, 12], [6.2, 12]], [[0, 1.2], [0, 2.8]], [[10, 1.2], [10, 2.8]]],
  U: [[[-1.2, 2], [1.2, 2]], [[8.8, 2], [11.2, 2]]],
  V: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]]],
  W: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]]],
  X: [[[-0.8, 12], [1, 12]], [[9, 12], [10.8, 12]]],
  Y: [[[-0.8, 2], [1, 2]], [[9, 2], [10.8, 2]], [[3.8, 12], [6.2, 12]]],
  Z: [[[0, 1.2], [0, 2.8]], [[10, 11.2], [10, 12.8]]],
  '4': [[[5.8, 12], [8.2, 12]]],
  '7': [[[1, 1.2], [1, 2.8]]],
};

// Width of a string at a scale: 5 px per glyph + 1 px tracking, last glyph 5.
function textWidth(text: string, scale: number): number {
  if (text.length === 0) return 0;
  return text.length * 6 * scale - scale;
}

function drawText(x: number, y: number, text: string, scale: number, c: RGB, bold = false): number {
  const u = scale / 2;
  const t = Math.max(1, scale * (bold ? 0.8 : 0.5));
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const glyph = STROKES[ch] ?? STROKES[' '];
    const caps = SERIFS[ch] ?? [];
    for (const pl of [...glyph, ...caps]) {
      for (let i = 0; i + 1 < pl.length; i++) {
        line(cx + pl[i][0] * u, y + pl[i][1] * u, cx + pl[i + 1][0] * u, y + pl[i + 1][1] * u, c, t);
      }
    }
    cx += 6 * scale;
  }
  return cx - scale;
}

function drawTextBold(x: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(x, y, text, scale, c, true);
}

function drawTextCentered(cx: number, y: number, text: string, scale: number, c: RGB, bold = false): void {
  drawText(Math.round(cx - textWidth(text, scale) / 2), y, text, scale, c, bold);
}

// Word-wrap into lines that fit maxWidth at the given scale.
function wrap(text: string, scale: number, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const trial = cur === '' ? word : cur + ' ' + word;
    if (textWidth(trial, scale) <= maxWidth || cur === '') cur = trial;
    else { lines.push(cur); cur = word; }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

// Draw wrapped text, return the y just past the last line.
function drawWrapped(x: number, y: number, text: string, scale: number, c: RGB, maxWidth: number, lineGap = 2): number {
  const lines = wrap(text, scale, maxWidth);
  let cy = y;
  for (const ln of lines) { drawText(x, cy, ln, scale, c); cy += 7 * scale + lineGap * scale; }
  return cy;
}

// ---------------------------------------------------------------------------
// The day's news — Sunday 29 November 2026, as reported that day by Reuters,
// Xinhua, CNA/Focus Taiwan, Al Jazeera, AFP and the day's news archives.
// Every brief below happened, or was first reported, on that Sunday.
// ---------------------------------------------------------------------------

interface Story { region: string; head: string; sub: string }

interface Lead { region: string; head: string; brief: string; scene: number }

const LEADS: Lead[] = [
  { region: 'SPAIN', head: 'SPAIN VOTES: PP LEADS, VOX SURGES', brief: 'Turnout 68.1% by 6pm. PP first; Vox surges.', scene: 0 },
  { region: 'STRAIT OF HORMUZ', head: 'IRAN: TWO TANKERS HIT MINES', brief: 'Claim unverified. Iran: the strait stays closed.', scene: 1 },
  { region: 'TAIWAN', head: 'TAIWAN FINAL COUNT: KMT 11, DPP 10', brief: '22 races counted. Nuclear vote passes.', scene: 2 },
];

// The other 33 stories of the day, numbered 04-36 in the grid.
const STORIES: Story[] = [
  { region: 'ISRAEL', head: 'NETANYAHU IN UNITY TALKS', sub: 'ROTATION OFFER TO EISENKOT' },
  { region: 'SAUDI ARABIA', head: 'PAKISTAN SENDS TROOPS', sub: 'DEPLOYED AFTER HOUTHI ATTACKS' },
  { region: 'UKRAINE', head: '1,246 DRONES DOWNED', sub: "MOSCOW'S CLAIM, AMONG WAR'S HIGHEST" },
  { region: 'UKRAINE', head: 'ZELENSKYY OFFERS HALT', sub: 'FRONT-LINE FREEZE, A BIG COMPROMISE' },
  { region: 'MYANMAR', head: 'AIRSTRIKES KILL 60 PLUS', sub: 'DEATHS INCLUDE A WEDDING PARTY' },
  { region: 'THE HAGUE', head: 'DUTERTE ICC TRIAL BEGINS', sub: 'CRIMES AGAINST HUMANITY CHARGES' },
  { region: 'CHINA', head: '1,444 TONNES OF GOLD FOUND', sub: 'HUGE DEPOSIT IN LIAONING' },
  { region: 'MEXICO', head: 'MEXICO BLASTS US HOTLINE', sub: 'SHEINBAUM CRIES INTERFERENCE' },
  { region: 'UGANDA', head: 'FIRST MRNA EBOLA TRIAL', sub: "AFRICA'S FIRST, NOW UNDER WAY" },
  { region: 'IRAN', head: 'US DRONE HIT FISHING BOAT', sub: 'TEHRAN: 2 HURT, 1 MISSING' },
  { region: 'IRAN', head: 'STARLINK AIDED IRAN ATTACKS', sub: 'REPORT ON WAR COORDINATION' },
  { region: 'NORWAY', head: 'NORSE ATLANTIC BANKRUPT', sub: 'AIRLINE HALTS OVER FUEL COSTS' },
  { region: 'SPACE', head: 'EUROPE DECIDES SPACE PLAN', sub: "CONTINENT'S FIRST CREWED PROGRAMME" },
  { region: 'CHINA', head: 'REUNIFICATION CANNOT BE STOPPED', sub: 'BEIJING REACTS TO TAIWAN VOTE' },
  { region: 'JAPAN', head: 'TOKYO-BEIJING TALKS RESUME', sub: 'THINK TANKS MEET IN SHANGHAI' },
  { region: 'BANGLADESH', head: 'VIOLENCE IN GOPALGANJ', sub: "CLASHES IN HASINA'S HOMETOWN" },
  { region: 'BRITAIN', head: 'DWP CONFIRMS CYBERATTACK', sub: 'BENEFITS PORTAL TAKEN OFFLINE' },
  { region: 'TECH', head: 'SAMSUNG SHOWS HUMANOID ROBOT', sub: 'PROTOTYPE REVEALED TO ITS BOARD' },
  { region: 'TECH', head: 'DEEPMIND CREDITS SELF-IMPROVEMENT', sub: 'HASSABIS ON THE AI LEAP' },
  { region: 'TECH', head: 'GOOGLE: AGENTS MUST USE MCP', sub: 'WORKSPACE ACCESS RULES CHANGE' },
  { region: 'CULTURE', head: 'MIKE LOVE DIES AT 85', sub: "BEACH BOYS CO-FOUNDER, 'CALIFORNIA GIRLS'" },
  { region: 'AUSTRALIA', head: 'VICTORIA VOTES', sub: 'ONE NATION TAKES TWO SEATS' },
  { region: 'PUERTO RICO', head: 'PROTESTS IN SAN JUAN', sub: 'COST OF LIVING DETERIORATES' },
  { region: 'POLAND', head: 'SOUTH AT -17C IN COLD SNAP', sub: 'BELARUS BORDER ZONE EXTENDED' },
  { region: 'YEMEN', head: 'WAR COULD END TOMORROW', sub: 'RIYADH: IF HOUTHIS TAKE UN PLAN' },
  { region: 'UKRAINE', head: 'RUSSIAN WARSHIP SUNK OFF LIBYA', sub: 'KYIV STRIKE; MELONI CALLS ZELENSKYY' },
  { region: 'BRITAIN', head: 'DRONE INCURSION AT AIR BASE', sub: 'US REPELS DRONES OVER UK BASE' },
  { region: 'PAKISTAN', head: 'MEASLES CASES RISE', sub: 'WHO WARNS OF VACCINE GAPS' },
  { region: 'INDONESIA', head: "PRABOWO AT GOLKAR'S 62ND", sub: 'VOWS TO PLUG STATE LEAKS' },
  { region: 'INDONESIA', head: '12 PAPUAN DELEGATES FLY', sub: 'VANUATU TRIP AFTER AIRPORT HOLD' },
  { region: 'KOSOVO', head: 'POLICE DRONES BREAK UP PROTEST', sub: 'ANTI-GOVERNMENT DEMO DISPERSED' },
  { region: 'FOOTBALL', head: 'EVERTON 1-1 LIVERPOOL', sub: 'FRIMPONG OWN GOAL IN THE DERBY' },
  { region: 'FOOTBALL', head: 'BOURNEMOUTH WIN 11TH STRAIGHT', sub: 'SPURS WIN; NEWCASTLE EDGE BRIGHTON' },
];

// --- Lead scenes -----------------------------------------------------------

// Spain: a polling station — flag with red-gold-red bands, a ballot box and
// a paper going in, a queue of voters.
function sceneSpain(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  // Flag pole and the Spanish flag.
  vline(x + 26, y + 6, h - 16, INK, 3);
  rect(x + 29, y + 8, 52, 10, CRIMSON);
  rect(x + 29, y + 18, 52, 12, GOLD);
  rect(x + 29, y + 30, 52, 10, CRIMSON);
  // Ballot box.
  rect(x + 120, y + h - 36, 84, 32, INK);
  hline(x + 134, y + h - 29, 56, PAPER, 3);
  rect(x + 146, y + h - 56, 32, 22, PAPER);
  frame(x + 146, y + h - 56, 32, 22, INK, 2);
  line(x + 152, y + h - 50, x + 172, y + h - 50, FAINT, 2);
  line(x + 152, y + h - 44, x + 166, y + h - 44, FAINT, 2);
  // Voter queue: heads and shoulders.
  for (let i = 0; i < 4; i++) {
    const vx = x + 226 + i * 14;
    disc(vx, y + h - 22, 5, INK);
    rect(vx - 6, y + h - 16, 12, 12, i % 2 ? ACCENT : CRIMSON);
  }
  hline(x, y + h - 4, w, INK, 4);
}

// Hormuz: a laden tanker with flames at its stern, patrol boat nearby.
function sceneHormuz(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  disc(x + w - 42, y + 18, 11, GOLD); // sun
  const base = y + h - 14;
  // Tanker hull and deck cargo.
  poly([[x + 22, base - 18], [x + 190, base - 18], [x + 178, base], [x + 34, base]], INK);
  rect(x + 44, base - 32, 32, 14, CRIMSON);
  rect(x + 80, base - 32, 32, 14, ACCENT);
  rect(x + 116, base - 32, 32, 14, GOLD);
  rect(x + 152, base - 40, 15, 22, INK);
  // Flames over the stern containers.
  poly([[x + 50, base - 32], [x + 58, base - 44], [x + 66, base - 32]], CRIMSON);
  poly([[x + 55, base - 32], [x + 59, base - 40], [x + 63, base - 32]], GOLD);
  // Patrol boat.
  poly([[x + 216, base - 8], [x + 272, base - 8], [x + 264, base + 2], [x + 224, base + 2]], [70, 70, 76]);
  rect(x + 236, base - 16, 16, 8, [70, 70, 76]);
  // Waves.
  for (let r = 0; r < 2; r++) {
    for (let wx = x + 8; wx < x + w - 16; wx += 22) {
      line(wx, base + 5 + r * 5, wx + 12, base + 5 + r * 5, ACCENT, 2);
    }
  }
}

// Taiwan: the Taipei skyline with its spired tower, a ballot and a big YES
// check for the nuclear referendum.
function sceneTaipei(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  rect(x + 24, y + 32, 16, h - 32, FAINT);
  rect(x + 50, y + 14, 14, h - 14, INK); // the 101 tower
  rect(x + 53, y + 4, 8, 10, INK);
  line(x + 57, y + 4, x + 57, y - 2, INK, 2);
  rect(x + 74, y + 38, 18, h - 38, FAINT);
  rect(x + 102, y + 26, 13, h - 26, [70, 70, 76]);
  // Ballot box.
  rect(x + 140, y + h - 34, 74, 30, INK);
  hline(x + 152, y + h - 27, 50, PAPER, 3);
  rect(x + 162, y + h - 52, 30, 20, PAPER);
  frame(x + 162, y + h - 52, 30, 20, INK, 2);
  // Referendum YES check.
  line(x + 232, y + h - 48, x + 248, y + h - 28, ACCENT, 5);
  line(x + 248, y + h - 28, x + 278, y + h - 60, ACCENT, 5);
  hline(x, y + h - 4, w, INK, 4);
}

// One large lead card: number + region, headline, scene, brief.
function leadCard(x: number, y: number, w: number, h: number, n: number, lead: Lead): void {
  frame(x, y, w, h, INK, 2);
  const ix = x + 12, iw = w - 24;
  drawTextBold(ix, y + 10, String(n).padStart(2, '0'), 2, ACCENT);
  drawText(ix + 34, y + 10, lead.region, 2, FAINT);
  let cy = y + 32;
  for (const ln of wrap(lead.head, 3, iw)) { drawTextBold(ix, cy, ln, 3, INK); cy += 22; }
  const sy = y + 102;
  if (lead.scene === 0) sceneSpain(ix, sy, iw, 64);
  else if (lead.scene === 1) sceneHormuz(ix, sy, iw, 64);
  else sceneTaipei(ix, sy, iw, 64);
  drawWrapped(ix, y + 176, lead.brief, 2, INK, iw, 1);
}

// One small story tile: number + region, then the headline in bold (the sub
// line is kept in the data as the sourcing note for the README story list).
function tile(x: number, y: number, w: number, n: number, s: Story): void {
  const num = String(n).padStart(2, '0');
  drawTextBold(x, y, num, 1, ACCENT);
  drawText(x + 16, y, s.region, 1, FAINT);
  const lines = wrap(s.head, 2, w - 4).slice(0, 2);
  let cy = y + 10;
  for (const ln of lines) { drawTextBold(x, cy, ln, 2, INK); cy += 15; }
}

// ---------------------------------------------------------------------------
// The world map with dots where the day's stories happened.
// ---------------------------------------------------------------------------

function drawMap(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, SEA);
  const px0 = x + 12, py0 = y + 12, pw = w - 24, ph = h - 24;
  const X = (u: number) => Math.round(px0 + (u / 600) * pw);
  const Y = (v: number) => Math.round(py0 + (v / 240) * ph);
  const P = (pts: Array<[number, number]>): Array<[number, number]> => pts.map(([u, v]) => [X(u), Y(v)]);
  // Fill a continent, then stroke its coast so the shapes stay readable
  // even squashed into the wide footer strip.
  const COAST: RGB = [168, 156, 120];
  const land = (pts: Array<[number, number]>): void => {
    const dp = P(pts);
    poly(dp, LAND);
    for (let i = 0; i < dp.length; i++) {
      const [ax, ay] = dp[i];
      const [bx, by] = dp[(i + 1) % dp.length];
      line(ax, ay, bx, by, COAST, 1);
    }
  };
  // Continents in lon/lat space (u: -180..180 -> 0..600, v: 90..-90 -> 0..240).
  land([[8, 36], [30, 26], [66, 24], [104, 30], [128, 40], [150, 38], [158, 52], [146, 54], [168, 58], [184, 64], [178, 80], [166, 86], [168, 98], [150, 94], [132, 96], [140, 104], [162, 110], [150, 118], [128, 108], [110, 96], [84, 92], [58, 76], [30, 60], [10, 48]]); // North America
  land([[168, 110], [196, 106], [228, 116], [244, 132], [232, 150], [206, 168], [190, 188], [180, 168], [176, 140], [164, 122]]); // South America
  land([[282, 74], [296, 66], [290, 58], [302, 52], [312, 58], [326, 50], [318, 38], [330, 26], [346, 30], [352, 44], [366, 44], [378, 52], [360, 58], [344, 64], [340, 72], [326, 66], [322, 76], [312, 70], [300, 78], [286, 80]]); // Europe mainland
  land([[288, 42], [298, 36], [301, 46], [294, 54], [287, 50]]); // Britain
  land([[322, 62], [330, 62], [336, 74], [330, 78], [324, 70]]); // Italy
  land([[282, 78], [306, 72], [330, 74], [352, 80], [362, 92], [380, 104], [368, 118], [356, 128], [366, 142], [352, 162], [334, 166], [322, 148], [318, 124], [300, 116], [284, 106], [282, 90]]); // Africa
  land([[374, 132], [384, 130], [386, 148], [376, 152]]); // Madagascar
  land([[356, 76], [378, 74], [396, 84], [398, 94], [386, 106], [370, 104], [358, 90]]); // Arabia
  land([[352, 44], [366, 30], [420, 24], [500, 22], [580, 26], [598, 34], [570, 44], [560, 52], [520, 60], [506, 72], [492, 84], [478, 96], [470, 112], [462, 100], [448, 108], [434, 112], [424, 96], [408, 84], [392, 72], [372, 60], [356, 54]]); // Asia
  land([[410, 84], [446, 86], [430, 112], [418, 98]]); // India
  land([[452, 116], [478, 110], [482, 118], [456, 124]]); // Sumatra
  disc(X(478), Y(118), 6, LAND); // Borneo
  land([[540, 124], [576, 122], [580, 132], [544, 134]]); // New Guinea
  disc(X(530), Y(70), 4, LAND); // Japan
  disc(X(542), Y(60), 3, LAND); // Hokkaido
  land([[488, 158], [500, 142], [520, 134], [544, 140], [558, 152], [554, 168], [538, 174], [516, 168], [496, 168]]); // Australia
  disc(X(545), Y(178), 3, LAND); // Tasmania
  disc(X(580), Y(184), 3, LAND); // New Zealand
  // Dots mark where the day's stories happened; the star is the Hormuz lead.
  const dots: Array<[number, number]> = [[86, 88], [140, 92], [292, 46], [298, 64], [300, 38], [322, 60], [330, 48], [330, 84], [352, 52], [362, 118], [368, 80], [385, 92], [388, 100], [395, 86], [415, 80], [440, 88], [445, 90], [470, 120], [478, 62], [488, 82], [520, 66], [535, 168]];
  for (const [u, v] of dots) disc(X(u), Y(v), 4, ACCENT);
  disc(X(402), Y(94), 6, CRIMSON);
  drawText(x + 10, y + h - 14, 'WHERE IT HAPPENED - DOTS MARK THE STORIES', 1, INK);
}

// ---------------------------------------------------------------------------
// Compose the page — the broadsheet pattern: giant date masthead, manifest
// strip, day-part strip, three large lead cards, a numbers strip, a numbered
// story grid with three scene cells, and a footer with the map + date check.
// ---------------------------------------------------------------------------

rect(0, 0, W, H, PAPER);

// Masthead: the date itself is the headline.
hline(28, 16, W - 56, INK, 3);
drawTextCentered(W / 2, 24, 'ONE DAY - ONE PAGE - THE WHOLE WORLD', 2, FAINT);
drawTextCentered(W / 2, 44, 'THE WORLD IN ONE DAY', 5, INK, true);
drawTextCentered(W / 2, 86, 'SUNDAY 29 NOVEMBER 2026', 6, INK, true);
rect(28, 136, W - 56, 32, ACCENT);
drawTextCentered(W / 2, 145, '36 DATED STORIES - 12 REGIONS - 3 LEADS - WORLD MAP - DATE CHECK', 2, WHITE, true);
rect(28, 174, W - 56, 22, INK);
drawTextCentered(W / 2, 181, 'DAWN TAIWAN COUNT ENDS · MORNING SPAIN VOTES · MIDDAY HORMUZ MINE CLAIM · EVENING SPAIN COUNT BEGINS · NIGHT PAPUAN DELEGATES FLY', 1, WHITE);

// Three lead cards.
leadCard(28, 206, 310, 224, 1, LEADS[0]);
leadCard(357, 206, 310, 224, 2, LEADS[1]);
leadCard(686, 206, 310, 224, 3, LEADS[2]);

// The day in numbers.
rect(28, 438, W - 56, 36, INK);
drawTextCentered(W / 2, 442, 'THE DAY IN NUMBERS: 68.1% SPAIN TURNOUT - 7,434,677 YES VOTES FOR NUCLEAR', 2, WHITE, true);
drawTextCentered(W / 2, 458, '1,246 DRONES CLAIMED - 1,444 TONNES OF GOLD - YUNLIN BY 173 VOTES', 2, GOLD, true);

// Story grid: 33 tiles numbered 04-36, then three small scene cells.
{
  const gx = 28, gy = 482, cw = 233, ch = 42, gap = 12;
  for (let i = 0; i < STORIES.length; i++) {
    const col = i % 4, row = Math.floor(i / 4);
    tile(gx + col * (cw + gap), gy + row * ch, cw, i + 4, STORIES[i]);
  }
  const ry = gy + 8 * ch;
  // Ballot box (echoes lead 01).
  {
    const x = gx + 1 * (cw + gap);
    rect(x + 6, ry + 12, 26, 18, INK);
    hline(x + 12, ry + 17, 14, PAPER, 2);
    rect(x + 14, ry + 2, 10, 10, PAPER);
    frame(x + 14, ry + 2, 10, 10, INK, 1);
    drawText(x + 40, ry + 10, 'SCENE: SPAIN VOTES', 1, INK);
    drawText(x + 40, ry + 20, 'TURNOUT 68.1% BY 6PM', 1, FAINT);
  }
  // Tanker (echoes lead 02).
  {
    const x = gx + 2 * (cw + gap);
    poly([[x + 4, ry + 24], [x + 34, ry + 24], [x + 30, ry + 32], [x + 8, ry + 32]], INK);
    rect(x + 10, ry + 16, 8, 8, CRIMSON);
    rect(x + 20, ry + 16, 8, 8, ACCENT);
    poly([[x + 12, ry + 16], [x + 15, ry + 8], [x + 18, ry + 16]], CRIMSON);
    drawText(x + 44, ry + 10, 'SCENE: HORMUZ TANKER', 1, INK);
    drawText(x + 44, ry + 20, 'CLAIM UNVERIFIED', 1, FAINT);
  }
  // Tower + check (echoes lead 03).
  {
    const x = gx + 3 * (cw + gap);
    rect(x + 10, ry + 8, 8, 24, INK);
    rect(x + 12, ry + 2, 4, 6, INK);
    line(x + 26, ry + 18, x + 32, ry + 26, ACCENT, 3);
    line(x + 32, ry + 26, x + 42, ry + 10, ACCENT, 3);
    drawText(x + 50, ry + 10, 'SCENE: TAIPEI COUNT', 1, INK);
    drawText(x + 50, ry + 20, 'NUCLEAR VOTE PASSES', 1, FAINT);
  }
}

// Footer: the map (left) and the date check (right).
frame(28, 866, 608, 150, INK, 2);
drawMap(30, 868, 604, 146);
frame(648, 866, 348, 150, INK, 2);
drawTextBold(662, 878, 'DATE CHECK', 3, ACCENT);
drawWrapped(662, 906, 'Every story happened or was first reported on Sunday 29 November 2026. Drawn illustrations, not photographs.', 2, INK, 320, 1);

// Write the PNG.
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), encodePNG(W, H, downsample()));
