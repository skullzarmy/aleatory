/**
 * Build-time generator for The Bridge:
 * 1. Renders reference images (`public/bridge/ref/span-N.png`) by executing
 *    each span's reference solution with the canonical xmur3/sfc32 PRNG.
 * 2. Packages standalone offline sketches into `public/bridge/aleatory-bridge-sketches.zip`
 *    with the dev-harness guard from `public/templates/vanilla/index.html`.
 *
 * Run: npm run bridge:build
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import vm from "node:vm";
import { BRIDGE_SPANS } from "../src/lib/bridge-content";
import { BRIDGE_SKETCHES } from "../src/lib/bridge-sketches";
import { zip } from "./lib/zip.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Load the canonical PRNG from src/lib/harness-core.js so reference PNGs match
// the isolate and renderer bit for bit.
const coreSrc = readFileSync(join(root, "src/lib/harness-core.js"), "utf8");
const coreSandbox: Record<string, unknown> = {};
vm.runInNewContext(`${coreSrc}\nthis.xmur3 = xmur3; this.sfc32 = sfc32;`, coreSandbox);
const xmur3 = coreSandbox.xmur3 as (str: string) => () => number;
const sfc32 = coreSandbox.sfc32 as (a: number, b: number, c: number, d: number) => () => number;

function makeAlea(seed: string) {
    const s = xmur3(seed);
    const rand = sfc32(s(), s(), s(), s());
    let readyCalled = false;
    let featuresObj: Record<string, unknown> | null = null;
    return {
        alea: {
            seed,
            hash: seed,
            params: {},
            rand,
            random: rand,
            randInt: (lo: number, hi: number) => Math.floor(rand() * (hi - lo + 1)) + lo,
            randBetween: (lo: number, hi: number) => lo + rand() * (hi - lo),
            pick: <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)],
            chance: (p: number) => rand() < p,
            param: (_name: string, fallback: unknown) => fallback,
            features: (o: Record<string, unknown>) => {
                featuresObj = o;
                return o;
            },
            ready: () => {
                readyCalled = true;
            },
        },
        wasReady: () => readyCalled,
        getFeatures: () => featuresObj,
    };
}

function parseHex(hex: string): [number, number, number] {
    const clean = hex.trim().replace(/^#/, "");
    const full =
        clean.length === 3
            ? clean
                  .split("")
                  .map((c) => c + c)
                  .join("")
            : clean;
    const n = Number.parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

interface DrawOp {
    kind: "rect" | "circle";
    x: number;
    y: number;
    w: number;
    h: number;
    r: number;
    color: [number, number, number];
    hex: string;
}

function extractInlineScript(html: string): string | null {
    const open = "<script>";
    const close = "</script>";
    const start = html.indexOf(open);
    if (start === -1) return null;
    const end = html.indexOf(close, start + open.length);
    if (end === -1) return null;
    return html.slice(start + open.length, end);
}

function executeSketch(html: string, seed: string): { ops: DrawOp[]; ready: boolean } {
    const scriptBody = extractInlineScript(html);
    if (!scriptBody) throw new Error("No <script> block in sketch");
    const ops: DrawOp[] = [];
    let currentFill = "#000000";
    let pendingArc: { x: number; y: number; r: number } | null = null;

    const ctx = {
        set fillStyle(val: string) {
            currentFill = String(val);
        },
        get fillStyle() {
            return currentFill;
        },
        scale() {},
        fillRect(x: number, y: number, w: number, h: number) {
            ops.push({
                kind: "rect",
                x,
                y,
                w,
                h,
                r: 0,
                color: parseHex(currentFill),
                hex: currentFill.toLowerCase(),
            });
        },
        beginPath() {
            pendingArc = null;
        },
        arc(x: number, y: number, r: number) {
            pendingArc = { x, y, r };
        },
        fill() {
            if (!pendingArc) return;
            ops.push({
                kind: "circle",
                x: pendingArc.x,
                y: pendingArc.y,
                w: 0,
                h: 0,
                r: pendingArc.r,
                color: parseHex(currentFill),
                hex: currentFill.toLowerCase(),
            });
            pendingArc = null;
        },
    };

    const { alea, wasReady } = makeAlea(seed);
    const canvas = {
        width: 1000,
        height: 1000,
        getContext: () => ctx,
    };
    const sandbox = {
        Math: Object.assign(Object.create(Math), { random: alea.rand }),
        window: {
            $alea: alea,
            innerWidth: 1000,
            innerHeight: 1000,
            devicePixelRatio: 1,
        },
        document: {
            getElementById: () => canvas,
        },
    };
    vm.runInNewContext(scriptBody, sandbox);
    return { ops, ready: wasReady() };
}

function rasterizeOps(ops: readonly DrawOp[], size: number): Uint8Array {
    const rgba = new Uint8Array(size * size * 4);
    const scale = size / 1000;

    for (const op of ops) {
        const [cr, cg, cb] = op.color;
        if (op.kind === "rect") {
            const x0 = Math.max(0, Math.floor(op.x * scale));
            const y0 = Math.max(0, Math.floor(op.y * scale));
            const x1 = Math.min(size, Math.ceil((op.x + op.w) * scale));
            const y1 = Math.min(size, Math.ceil((op.y + op.h) * scale));
            for (let py = y0; py < y1; py++) {
                for (let px = x0; px < x1; px++) {
                    const idx = (py * size + px) * 4;
                    rgba[idx] = cr;
                    rgba[idx + 1] = cg;
                    rgba[idx + 2] = cb;
                    rgba[idx + 3] = 255;
                }
            }
        } else {
            const cx = op.x * scale;
            const cy = op.y * scale;
            const rad = op.r * scale;
            const x0 = Math.max(0, Math.floor(cx - rad - 1));
            const y0 = Math.max(0, Math.floor(cy - rad - 1));
            const x1 = Math.min(size, Math.ceil(cx + rad + 1));
            const y1 = Math.min(size, Math.ceil(cy + rad + 1));
            for (let py = y0; py < y1; py++) {
                for (let px = x0; px < x1; px++) {
                    const dist = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
                    const cov = Math.max(0, Math.min(1, rad + 0.5 - dist));
                    if (cov <= 0) continue;
                    const idx = (py * size + px) * 4;
                    if (cov >= 1) {
                        rgba[idx] = cr;
                        rgba[idx + 1] = cg;
                        rgba[idx + 2] = cb;
                        rgba[idx + 3] = 255;
                    } else {
                        rgba[idx] = Math.round(rgba[idx] * (1 - cov) + cr * cov);
                        rgba[idx + 1] = Math.round(rgba[idx + 1] * (1 - cov) + cg * cov);
                        rgba[idx + 2] = Math.round(rgba[idx + 2] * (1 - cov) + cb * cov);
                        rgba[idx + 3] = 255;
                    }
                }
            }
        }
    }
    return rgba;
}

// CRC-32 table for minimal PNG encoding.
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    CRC_TABLE[i] = c >>> 0;
}
function crc32(buf: Uint8Array): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const header = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(header), 0);
    return Buffer.concat([len, header, crc]);
}
function encodePng(rgba: Uint8Array, width: number, height: number): Buffer {
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) {
        const rowOffset = y * (width * 4 + 1);
        raw[rowOffset] = 0;
        raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowOffset + 1);
    }
    const idat = deflateSync(raw, { level: 9 });
    return Buffer.concat([
        sig,
        pngChunk("IHDR", ihdr),
        pngChunk("IDAT", idat),
        pngChunk("IEND", new Uint8Array(0)),
    ]);
}

function renderGridPng(html: string, baseSeed: string, outSize: number): Buffer {
    const gap = 8;
    const tile = Math.floor((outSize - gap * 5) / 4);
    const out = new Uint8Array(outSize * outSize * 4);
    for (let i = 0; i < out.length; i += 4) {
        out[i] = 24;
        out[i + 1] = 25;
        out[i + 2] = 29;
        out[i + 3] = 255;
    }
    for (let idx = 0; idx < 16; idx++) {
        const { ops } = executeSketch(html, `${baseSeed}:${idx}`);
        const buf = rasterizeOps(ops, tile);
        const gx = idx % 4;
        const gy = Math.floor(idx / 4);
        const ox = gap + gx * (tile + gap);
        const oy = gap + gy * (tile + gap);
        for (let y = 0; y < tile; y++) {
            const srcStart = y * tile * 4;
            const dstStart = ((oy + y) * outSize + ox) * 4;
            out.set(buf.subarray(srcStart, srcStart + tile * 4), dstStart);
        }
    }
    return encodePng(out, outSize, outSize);
}

// 1. Render reference images for every defined span sketch.
const refDir = join(root, "public/bridge/ref");
mkdirSync(refDir, { recursive: true });

let rendered = 0;
for (const key of Object.keys(BRIDGE_SKETCHES).sort((a, b) => Number(a) - Number(b))) {
    const pair = BRIDGE_SKETCHES[Number(key)];
    let seed = pair.referenceSeed;
    if (pair.span === 4) {
        // Ensure reference seed draws exactly 3 gold squares to match the alt text.
        for (let attempt = 0; attempt < 200; attempt++) {
            const candidate = attempt === 0 ? seed : `${seed}:${attempt}`;
            const { ops } = executeSketch(pair.reference, candidate);
            const goldCount = ops.filter((o) => o.kind === "rect" && o.hex === "#d4af37").length;
            if (goldCount === 3) {
                seed = candidate;
                break;
            }
        }
    }
    if (pair.span === 5 || pair.span === 7 || pair.span === 8) {
        // Pick a deterministic seed drawing ~100 shapes to match the alt text.
        for (let attempt = 0; attempt < 200; attempt++) {
            const candidate = attempt === 0 ? seed : `${seed}:${attempt}`;
            const { ops } = executeSketch(pair.reference, candidate);
            const shapeCount = ops.length - 1; // minus background fillRect
            if (shapeCount >= 95 && shapeCount <= 105) {
                seed = candidate;
                break;
            }
        }
    }
    const png = pair.referenceGrid
        ? renderGridPng(pair.reference, seed, 600)
        : (() => {
              const { ops, ready } = executeSketch(pair.reference, seed);
              if (!ready) throw new Error(`Span ${pair.span} reference did not call alea.ready()`);
              return encodePng(rasterizeOps(ops, 600), 600, 600);
          })();
    writeFileSync(join(refDir, `span-${pair.span}.png`), png);
    rendered++;
}

// 2. Package standalone offline sketches with the vanilla dev-harness guard.
const vanillaHtml = readFileSync(join(root, "public/templates/vanilla/index.html"), "utf8");
const HARNESS_RE = /\/\/ alea:harness:start\n([\s\S]*?)\n\s*\/\/ alea:harness:end/;
const devHarness = vanillaHtml.match(HARNESS_RE)?.[1];
if (!devHarness) {
    console.error("No harness markers in public/templates/vanilla/index.html");
    process.exit(1);
}

const zipEntries: { name: string; data: string }[] = [];
for (const span of BRIDGE_SPANS) {
    const pair = BRIDGE_SKETCHES[span.number];
    if (!pair) continue;
    const standalone = pair.start.replace("// alea:dev-harness", () => devHarness);
    zipEntries.push({
        name: `${span.slug}.html`,
        data: standalone,
    });
}
if (zipEntries.length > 0) {
    writeFileSync(join(root, "public/bridge/aleatory-bridge-sketches.zip"), zip(zipEntries));
}

console.log(
    `bridge: ${rendered} reference image(s) rendered, ${zipEntries.length} offline sketch(es) zipped`,
);
