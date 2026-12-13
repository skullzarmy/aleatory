/**
 * Aleatory's own ALEATORY-001 showcase generator ("Meridian") used as the
 * default live hero artwork on `/` when `HOME.heroGenerator` is not set.
 * Self-contained HTML with zero external assets, deterministic from `window.$alea`.
 */

export const HERO_SHOWCASE = {
    title: "Meridian",
    artist: "Aleatory",
    href: "/studio",
    coverPath: "/home/meridian-cover.png",
    initialSeed: "ooMeridian7a3f9c4e2b8d1a6f5e0c3b9a4d7e2f8c1b6a9d3e5f0a2c8b4",
} as const;

export const HERO_SHOWCASE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Meridian</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #14161c; }
  canvas { display: block; width: 100%; height: 100%; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
const alea = window.$alea;
const PALETTES = [
  { name: "Obsidian Transit", bg: "#14161c", panel: "#1c1f28", ink: "#eeeae2", accents: ["#fbbf24", "#2dd4bf", "#6084e9"] },
  { name: "Archival Paper", bg: "#f4efe6", panel: "#ebe4d6", ink: "#191c22", accents: ["#d94e2a", "#2b59c3", "#d4911a"] },
  { name: "Linen & Teal", bg: "#ece9e1", panel: "#e1ddd2", ink: "#16232b", accents: ["#0f766e", "#c9532b", "#c98b1e"] },
  { name: "Midnight Plot", bg: "#12192c", panel: "#1a233b", ink: "#f1ebe0", accents: ["#6084e9", "#f59e0b", "#38bdf8"] },
  { name: "Sand & Cobalt", bg: "#f6f1e8", panel: "#ece5d8", ink: "#1b2845", accents: ["#3c67dd", "#b45309", "#1f7a6e"] },
];
const palette = alea.pick(PALETTES);
const splits = alea.randInt(5, 8);
const rings = alea.randInt(2, 4);
const pad = 64;
const gap = 14;

const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");

function setup() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.floor(window.innerWidth));
  const h = Math.max(1, Math.floor(window.innerHeight));
  const s = Math.min(w, h);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.translate((w - s) / 2, (h - s) / 2);
  ctx.scale(s / 1000, s / 1000);
}

function hexRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
}

function subdivide() {
  const rects = [{ x: pad, y: pad, w: 1000 - pad * 2, h: 1000 - pad * 2 }];
  for (let step = 0; step < splits; step++) {
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < rects.length; i++) {
      const score = rects[i].w * rects[i].h * alea.randBetween(0.75, 1.35);
      if (score > bestScore) { bestScore = score; bestIdx = i; }
    }
    const r = rects[bestIdx];
    const vertical = r.w > r.h * 1.15 ? true : r.h > r.w * 1.15 ? false : alea.chance(0.5);
    if ((vertical && r.w < 190) || (!vertical && r.h < 190)) continue;
    rects.splice(bestIdx, 1);
    const ratio = alea.randBetween(0.36, 0.64);
    if (vertical) {
      const w1 = r.w * ratio - gap / 2;
      const w2 = r.w - w1 - gap;
      rects.push({ x: r.x, y: r.y, w: w1, h: r.h }, { x: r.x + w1 + gap, y: r.y, w: w2, h: r.h });
    } else {
      const h1 = r.h * ratio - gap / 2;
      const h2 = r.h - h1 - gap;
      rects.push({ x: r.x, y: r.y, w: r.w, h: h1 }, { x: r.x, y: r.y + h1 + gap, w: r.w, h: h2 });
    }
  }
  return rects;
}

function drawArcs(cell, accent) {
  const corners = [
    [cell.x, cell.y],
    [cell.x + cell.w, cell.y],
    [cell.x + cell.w, cell.y + cell.h],
    [cell.x, cell.y + cell.h],
  ];
  const [cx, cy] = alea.pick(corners);
  const maxR = Math.hypot(cell.w, cell.h) * 0.95;
  const count = alea.randInt(5, 9);
  const boldIdx = alea.randInt(1, count - 1);
  if (alea.chance(0.55)) {
    ctx.fillStyle = hexRgba(accent, 0.16);
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 1; i <= count; i++) {
    const r = (i / count) * maxR;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = i === boldIdx ? accent : hexRgba(palette.ink, i % 2 === 0 ? 0.62 : 0.28);
    ctx.lineWidth = i === boldIdx ? 6 : 2.4;
    ctx.stroke();
  }
}

function drawRibbons(cell, accent) {
  const horiz = cell.w >= cell.h ? alea.chance(0.7) : alea.chance(0.3);
  const lines = alea.randInt(8, 15);
  const freq = alea.randBetween(1.4, 3.0);
  const phase = alea.randBetween(0, Math.PI * 2);
  const amp = Math.min(cell.w, cell.h) * alea.randBetween(0.06, 0.14);
  const accentLine = alea.randInt(1, lines - 2);
  for (let i = 0; i < lines; i++) {
    const frac = (i + 0.5) / lines;
    ctx.beginPath();
    const steps = 28;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const wave = Math.sin(t * Math.PI * freq + phase + i * 0.35) * amp;
      const x = horiz ? cell.x + t * cell.w : cell.x + frac * cell.w + wave;
      const y = horiz ? cell.y + frac * cell.h + wave : cell.y + t * cell.h;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i === accentLine ? accent : hexRgba(palette.ink, 0.25 + frac * 0.45);
    ctx.lineWidth = i === accentLine ? 5.5 : 2.2;
    ctx.lineCap = "round";
    ctx.stroke();
  }
}

function drawLattice(cell, accent) {
  const step = Math.max(36, Math.min(cell.w, cell.h) / alea.randInt(3, 5));
  const cols = Math.max(2, Math.floor((cell.w - 20) / step));
  const rows = Math.max(2, Math.floor((cell.h - 20) / step));
  const ox = cell.x + (cell.w - cols * step) / 2;
  const oy = cell.y + (cell.h - rows * step) / 2;
  const useCircles = alea.chance(0.5);
  const altAccent = alea.pick(palette.accents);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = ox + (c + 0.5) * step + alea.randBetween(-step * 0.1, step * 0.1);
      const cy = oy + (r + 0.5) * step + alea.randBetween(-step * 0.1, step * 0.1);
      const sz = step * alea.randBetween(0.42, 0.72);
      const isAcc = alea.chance(0.2);
      const col = isAcc ? (alea.chance(0.5) ? accent : altAccent) : palette.ink;
      ctx.save();
      ctx.translate(cx, cy);
      if (!useCircles) ctx.rotate(alea.randBetween(-0.22, 0.22));
      if (useCircles) {
        ctx.beginPath();
        ctx.arc(0, 0, sz / 2, 0, Math.PI * 2);
        if (isAcc) { ctx.fillStyle = col; ctx.fill(); }
        else { ctx.strokeStyle = hexRgba(col, 0.65); ctx.lineWidth = 2.4; ctx.stroke(); }
      } else {
        if (isAcc) { ctx.fillStyle = col; ctx.fillRect(-sz / 2, -sz / 2, sz, sz); }
        else { ctx.strokeStyle = hexRgba(col, 0.6); ctx.lineWidth = 2.4; ctx.strokeRect(-sz / 2, -sz / 2, sz, sz); }
      }
      ctx.restore();
    }
  }
}

function drawBlock(cell, accent) {
  ctx.fillStyle = accent;
  ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
  const cx = cell.x + cell.w * alea.randBetween(0.32, 0.68);
  const cy = cell.y + cell.h * alea.randBetween(0.32, 0.68);
  const rad = Math.min(cell.w, cell.h) * alea.randBetween(0.24, 0.42);
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, Math.PI * 2);
  ctx.fillStyle = alea.chance(0.55) ? palette.bg : palette.ink;
  ctx.fill();
  if (alea.chance(0.5)) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = alea.pick(palette.accents);
    ctx.fill();
  }
}

function render() {
  setup();
  const cells = subdivide();
  const solidIdx = alea.randInt(0, cells.length - 1);

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const accent = palette.accents[i % palette.accents.length];
    ctx.save();
    ctx.beginPath();
    ctx.rect(cell.x, cell.y, cell.w, cell.h);
    ctx.fillStyle = palette.panel;
    ctx.fill();
    ctx.clip();

    if (i === solidIdx) {
      drawBlock(cell, accent);
    } else {
      const motif = alea.randInt(0, 2);
      if (motif === 0) drawArcs(cell, accent);
      else if (motif === 1) drawRibbons(cell, accent);
      else drawLattice(cell, accent);
    }
    ctx.restore();

    ctx.strokeStyle = hexRgba(palette.ink, 0.22);
    ctx.lineWidth = 2;
    ctx.strokeRect(cell.x, cell.y, cell.w, cell.h);
  }

  // Sweeping meridian orbital arcs tying the composition together
  const ox = alea.randBetween(380, 620);
  const oy = alea.randBetween(380, 620);
  const maxOrbit = Math.min(ox, 1000 - ox, oy, 1000 - oy) - 42;
  for (let i = 0; i < rings; i++) {
    const rad = alea.randBetween(Math.min(180, maxOrbit * 0.55), maxOrbit);
    const a0 = alea.randBetween(0, Math.PI * 2);
    const sweep = alea.randBetween(Math.PI * 0.55, Math.PI * 1.45);
    const col = i === 0 ? palette.accents[0] : palette.ink;
    ctx.beginPath();
    ctx.arc(ox, oy, rad, a0, a0 + sweep);
    ctx.strokeStyle = i === 0 ? col : hexRgba(col, 0.55);
    ctx.lineWidth = i === 0 ? 4.5 : 2.2;
    ctx.lineCap = "round";
    ctx.stroke();

    const ex = ox + Math.cos(a0 + sweep) * rad;
    const ey = oy + Math.sin(a0 + sweep) * rad;
    ctx.beginPath();
    ctx.arc(ex, ey, i === 0 ? 8 : 5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
  }

  // Fine archival corner registration marks
  ctx.strokeStyle = hexRgba(palette.ink, 0.35);
  ctx.lineWidth = 2;
  const m = 34;
  const t = 14;
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [1000 - m, m, -1, 1], [m, 1000 - m, 1, -1], [1000 - m, 1000 - m, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x, y + sy * t);
    ctx.lineTo(x, y);
    ctx.lineTo(x + sx * t, y);
    ctx.stroke();
  }

  alea.features({ Palette: palette.name, Cells: cells.length, Rings: rings });
  alea.ready();
}

render();
</script>
</body>
</html>
`;
