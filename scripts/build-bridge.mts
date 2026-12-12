/**
 * Build-time generator for The Bridge:
 * Renders reference images (`public/bridge/ref/span-1.png` through `span-7.png`)
 * by executing Steps 1 to 5 reference solutions with the canonical xmur3/sfc32
 * PRNG, plus schematic diagrams for Step 6 (anatomy) and Step 7 (Studio).
 *
 * Run: npm run bridge:build
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import vm from "node:vm";
import { BRIDGE_SKETCHES } from "../src/lib/bridge-sketches";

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

function fillBox(
    buf: Uint8Array,
    size: number,
    x: number,
    y: number,
    w: number,
    h: number,
    hex: string,
) {
    const [r, g, b] = parseHex(hex);
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(size, Math.ceil(x + w));
    const y1 = Math.min(size, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
            const idx = (py * size + px) * 4;
            buf[idx] = r;
            buf[idx + 1] = g;
            buf[idx + 2] = b;
            buf[idx + 3] = 255;
        }
    }
}

function blit(
    dst: Uint8Array,
    dstSize: number,
    src: Uint8Array,
    srcSize: number,
    ox: number,
    oy: number,
) {
    for (let y = 0; y < srcSize; y++) {
        if (oy + y < 0 || oy + y >= dstSize) continue;
        const srcStart = y * srcSize * 4;
        const dstStart = ((oy + y) * dstSize + ox) * 4;
        dst.set(src.subarray(srcStart, srcStart + srcSize * 4), dstStart);
    }
}

function renderGridPng(html: string, baseSeed: string, outSize: number): Buffer {
    const gap = 8;
    const tile = Math.floor((outSize - gap * 5) / 4);
    const out = new Uint8Array(outSize * outSize * 4);
    fillBox(out, outSize, 0, 0, outSize, outSize, "#18191d");
    for (let idx = 0; idx < 16; idx++) {
        const { ops } = executeSketch(html, `${baseSeed}:${idx}`);
        const buf = rasterizeOps(ops, tile);
        const gx = idx % 4;
        const gy = Math.floor(idx / 4);
        blit(out, outSize, buf, tile, gap + gx * (tile + gap), gap + gy * (tile + gap));
    }
    return encodePng(out, outSize, outSize);
}

// 5x7 uppercase bitmap glyphs for diagram labels on span-6.png and span-7.png.
const FONT_5X7: Record<string, readonly string[]> = {
    A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
    L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

function drawLabel(
    buf: Uint8Array,
    size: number,
    text: string,
    x: number,
    y: number,
    scale: number,
    hex: string,
) {
    let cursor = x;
    for (const ch of text.toUpperCase()) {
        const glyph = FONT_5X7[ch] ?? FONT_5X7[" "];
        for (let gy = 0; gy < 7; gy++) {
            for (let gx = 0; gx < 5; gx++) {
                if (glyph[gy][gx] === "1") {
                    fillBox(buf, size, cursor + gx * scale, y + gy * scale, scale, scale, hex);
                }
            }
        }
        cursor += 6 * scale;
    }
}

/** Step 6 reference: a complete file in the editor with 4 labelled parts (page, setup, your art, ready). */
function renderStep6AnatomyPng(outSize: number): Buffer {
    const out = new Uint8Array(outSize * outSize * 4);
    fillBox(out, outSize, 0, 0, outSize, outSize, "#16181e");
    // Gutter column
    fillBox(out, outSize, 0, 0, 140, outSize, "#121419");
    fillBox(out, outSize, 140, 0, 2, outSize, "#2a2e39");

    const bands = [
        { y: 28, h: 96, badge: "PAGE", accent: "#6084e9", lines: [190, 260, 150] },
        { y: 142, h: 152, badge: "SETUP", accent: "#2a9d8f", lines: [240, 310, 280, 220, 260] },
        {
            y: 312,
            h: 176,
            badge: "YOUR ART",
            accent: "#e4572e",
            lines: [290, 330, 250, 310, 200, 270],
        },
        { y: 506, h: 66, badge: "READY", accent: "#e9c46a", lines: [180] },
    ];

    for (const band of bands) {
        // Section panel + accent stripe
        fillBox(out, outSize, 156, band.y, 418, band.h, "#1d2029");
        fillBox(out, outSize, 156, band.y, 5, band.h, band.accent);
        // Gutter pill
        fillBox(out, outSize, 16, band.y + 12, 110, 28, "#1f2433");
        fillBox(out, outSize, 16, band.y + 12, 4, 28, band.accent);
        drawLabel(out, outSize, band.badge, 26, band.y + 19, 2, "#f4f4f6");
        // Stylized code bars inside the section
        band.lines.forEach((len, idx) => {
            const ly = band.y + 18 + idx * 24;
            if (ly + 10 < band.y + band.h) {
                fillBox(out, outSize, 178, ly, len, 10, idx === 0 ? band.accent : "#5b6478");
            }
        });
    }

    return encodePng(out, outSize, outSize);
}

/** Step 7 reference: Studio split-pane workspace (code left, preview + 16 versions right). */
function renderStep7StudioPng(scatterHtml: string, seed: string, outSize: number): Buffer {
    const out = new Uint8Array(outSize * outSize * 4);
    fillBox(out, outSize, 0, 0, outSize, outSize, "#16181e");
    // Top Studio header bar
    fillBox(out, outSize, 0, 0, outSize, 56, "#1c1f27");
    fillBox(out, outSize, 0, 56, outSize, 2, "#2b2f3a");
    drawLabel(out, outSize, "STUDIO", 22, 20, 2, "#f4f4f6");
    fillBox(out, outSize, 476, 14, 104, 28, "#3e63dd");

    // Left half: code editor pane
    fillBox(out, outSize, 0, 58, 286, outSize - 58, "#14161c");
    fillBox(out, outSize, 286, 58, 2, outSize - 58, "#2b2f3a");
    drawLabel(out, outSize, "CODE", 20, 74, 2, "#9aa5b8");
    const codeLines = [170, 210, 140, 220, 190, 120, 230, 160, 200, 180, 150, 215, 130, 195];
    codeLines.forEach((len, idx) => {
        const ly = 108 + idx * 32;
        if (ly + 10 < outSize - 16) {
            const color =
                idx === 1 ? "#e4572e" : idx === 2 ? "#2a9d8f" : idx === 6 ? "#6084e9" : "#495164";
            fillBox(out, outSize, 20, ly, 24, 10, "#2f3542");
            fillBox(out, outSize, 56, ly, len, 10, color);
        }
    });

    // Right half: main preview on top + 16 versions grid below
    const { ops } = executeSketch(scatterHtml, seed);
    const mainPreview = rasterizeOps(ops, 244);
    fillBox(out, outSize, 322, 74, 248, 248, "#2b2f3a");
    blit(out, outSize, mainPreview, 244, 324, 76);

    const gridGap = 6;
    const tile = 56;
    const gridX = 324;
    const gridY = 340;
    for (let idx = 0; idx < 16; idx++) {
        const { ops: tileOps } = executeSketch(scatterHtml, `${seed}:${idx}`);
        const buf = rasterizeOps(tileOps, tile);
        const gx = idx % 4;
        const gy = Math.floor(idx / 4);
        blit(out, outSize, buf, tile, gridX + gx * (tile + gridGap), gridY + gy * (tile + gridGap));
    }

    return encodePng(out, outSize, outSize);
}

const refDir = join(root, "public/bridge/ref");
mkdirSync(refDir, { recursive: true });

// Remove legacy artifacts replaced by the workspace restructure.
rmSync(join(root, "public/bridge/aleatory-bridge-sketches.zip"), { force: true });
rmSync(join(refDir, "span-8.png"), { force: true });

let rendered = 0;
for (const spanNum of [1, 2, 3, 4, 5]) {
    const pair = BRIDGE_SKETCHES[spanNum];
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

writeFileSync(join(refDir, "span-6.png"), renderStep6AnatomyPng(600));
rendered++;

writeFileSync(
    join(refDir, "span-7.png"),
    renderStep7StudioPng(BRIDGE_SKETCHES[5].reference, BRIDGE_SKETCHES[5].referenceSeed, 600),
);
rendered++;

console.log(`bridge: ${rendered} reference image(s) rendered`);
