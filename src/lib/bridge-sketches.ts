/**
 * Starting sketches and reference solutions for The Bridge.
 * Every sketch uses a fixed 1000x1000 Canvas 2D coordinate space scaled to fit,
 * randomness strictly through `alea`, and `alea.ready()` after drawing.
 */
import { BRIDGE_SETUP_MARKER } from "./bridge-detect";

const SETUP_HEAD = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>The Bridge</title>
  <style>
    html, body { margin: 0; height: 100%; background: #141416; display: grid; place-items: center; overflow: hidden; }
    canvas { width: 100vmin; height: 100vmin; display: block; }
  </style>
</head>
<body>
<canvas id="art"></canvas>
<script>
// alea:dev-harness
const alea = window.$alea;
const canvas = document.getElementById("art");
const ctx = canvas.getContext("2d");
const side = Math.max(300, Math.min(window.innerWidth || 1000, window.innerHeight || 1000));
const dpr = Math.min(window.devicePixelRatio || 1, 2);
canvas.width = Math.round(side * dpr);
canvas.height = Math.round(side * dpr);
ctx.scale(canvas.width / 1000, canvas.height / 1000);

function fillBackground(hex) {
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 1000, 1000);
}

function circle(x, y, diameter, hex) {
  ctx.fillStyle = hex;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, diameter / 2), 0, Math.PI * 2);
  ctx.fill();
}

function square(x, y, size, hex) {
  const s = Math.max(1, size);
  ctx.fillStyle = hex;
  ctx.fillRect(x - s / 2, y - s / 2, s, s);
}
${BRIDGE_SETUP_MARKER}`;

const SETUP_FOOT = `</script>
</body>
</html>
`;

function wrapSketch(editableCode: string): string {
    return `${SETUP_HEAD}\n${editableCode.trim()}\n${SETUP_FOOT}`;
}

export interface BridgeSketchPair {
    readonly span: number;
    readonly start: string;
    readonly reference: string;
    readonly referenceSeed: string;
    /** When true, build-bridge renders a 4x4 contact sheet of 16 seeds for the reference image. */
    readonly referenceGrid?: boolean;
}

const SPAN_1_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Circle diameter in canvas units (0 to 1000)
const size = 300;
// Horizontal position (0 is left, 1000 is right)
const x = 500;
// Vertical position (0 is top, 1000 is bottom)
const y = 500;

fillBackground(background);
circle(x, y, size, color);

alea.ready();
`);

const SPAN_1_REF = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#2a9d8f";
// Circle diameter in canvas units (0 to 1000)
const size = 420;
// Horizontal position (0 is left, 1000 is right)
const x = 380;
// Vertical position (0 is top, 1000 is bottom)
const y = 540;

fillBackground(background);
circle(x, y, size, color);

alea.ready();
`);

const SPAN_2_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Number of columns across
const columns = 8;
// Number of rows down
const rows = 8;
// Space between circle centers
const spacing = 100;
// Circle diameter
const size = 60;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    // Where this circle sits on the grid
    const gridX = startX + col * spacing;
    const gridY = startY + row * spacing;
    circle(gridX, gridY, size, color);
  }
}

alea.ready();
`);

const SPAN_2_REF = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Number of columns across
const columns = 12;
// Number of rows down
const rows = 12;
// Space between circle centers
const spacing = 75;
// Circle diameter
const size = 45;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    // Where this circle sits on the grid
    const gridX = startX + col * spacing;
    const gridY = startY + row * spacing;
    circle(gridX, gridY, size, color);
  }
}

alea.ready();
`);

const SPAN_3_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Number of columns across
const columns = 8;
// Number of rows down
const rows = 8;
// Space between circle centers
const spacing = 100;
// Smallest circle diameter
const minSize = 20;
// Largest circle diameter
const maxSize = 80;
// Maximum random drift from the grid
const wobble = 0;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    // Where this circle sits on the grid
    const gridX = startX + col * spacing;
    const gridY = startY + row * spacing;
    // A random drift, up to wobble in any direction
    const nudgeX = alea.randBetween(-wobble, wobble);
    const nudgeY = alea.randBetween(-wobble, wobble);
    // A random size between your two limits
    const d = alea.randBetween(minSize, maxSize);
    circle(gridX + nudgeX, gridY + nudgeY, d, color);
  }
}

alea.ready();
`);

const SPAN_3_REF = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Number of columns across
const columns = 8;
// Number of rows down
const rows = 8;
// Space between circle centers
const spacing = 100;
// Smallest circle diameter
const minSize = 10;
// Largest circle diameter
const maxSize = 90;
// Maximum random drift from the grid
const wobble = 25;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    // Where this circle sits on the grid
    const gridX = startX + col * spacing;
    const gridY = startY + row * spacing;
    // A random drift, up to wobble in any direction
    const nudgeX = alea.randBetween(-wobble, wobble);
    const nudgeY = alea.randBetween(-wobble, wobble);
    // A random size between your two limits
    const d = alea.randBetween(minSize, maxSize);
    circle(gridX + nudgeX, gridY + nudgeY, d, color);
  }
}

alea.ready();
`);

const SPAN_4_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Circle color
const color = "#e4572e";
// Number of columns across
const columns = 8;
// Number of rows down
const rows = 8;
// Space between circle centers
const spacing = 100;
// Smallest shape size
const minSize = 10;
// Largest shape size
const maxSize = 90;
// Maximum random drift from the grid
const wobble = 25;
// Chance (0 to 1) that a shape becomes a rare gold square
const goldChance = 0.05;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    // Where this circle sits on the grid
    const gridX = startX + col * spacing;
    const gridY = startY + row * spacing;
    // A random drift, up to wobble in any direction
    const nudgeX = alea.randBetween(-wobble, wobble);
    const nudgeY = alea.randBetween(-wobble, wobble);
    // A random size between your two limits
    const d = alea.randBetween(minSize, maxSize);
    // Roll the dice: true about goldChance of the time
    if (alea.chance(goldChance)) {
      square(gridX + nudgeX, gridY + nudgeY, d, "#d4af37");
    } else {
      circle(gridX + nudgeX, gridY + nudgeY, d, color);
    }
  }
}

alea.ready();
`);

const SPAN_5_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Three color palettes (each seed picks one)
const palettes = [
  ["#e4572e", "#2a9d8f", "#264653", "#e9c46a"],
  ["#3d405b", "#e07a5f", "#81b29a", "#f2cc8f"],
  ["#1d3557", "#e63946", "#457b9d", "#a8dadc"],
];
// Fewest shapes drawn on any seed
const minCount = 60;
// Most shapes drawn on any seed
const maxCount = 200;
// Smallest shape size
const minSize = 14;
// Largest shape size
const maxSize = 84;
// Chance (0 to 1) that a shape is a square instead of a circle
const squareChance = 0.2;

fillBackground(background);

// Pick one palette for this whole piece
const paletteIndex = alea.randInt(0, palettes.length - 1);
const palette = palettes[paletteIndex];
// Pick how many shapes this piece gets
const count = alea.randInt(minCount, maxCount);

for (let i = 0; i < count; i++) {
  // A random spot, keeping 100 units clear of the edges
  const x = alea.randBetween(100, 900);
  const y = alea.randBetween(100, 900);
  const d = alea.randBetween(minSize, maxSize);
  // Pick one color from this piece's palette
  const c = alea.pick(palette);
  if (alea.chance(squareChance)) {
    square(x, y, d, c);
  } else {
    circle(x, y, d, c);
  }
}

alea.ready();
`);

const SPAN_5_REF = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Three color palettes (each seed picks one)
const palettes = [
  ["#1b3b6f", "#e4572e", "#264653", "#f4a261"],
  ["#1b3b6f", "#e4572e", "#2a9d8f", "#e9c46a"],
  ["#1b3b6f", "#e4572e", "#3d5a80", "#ee6c4d"],
];
// Fewest shapes drawn on any seed
const minCount = 75;
// Most shapes drawn on any seed
const maxCount = 135;
// Smallest shape size
const minSize = 14;
// Largest shape size
const maxSize = 84;
// Chance (0 to 1) that a shape is a square instead of a circle
const squareChance = 0.25;

fillBackground(background);

// Pick one palette for this whole piece
const paletteIndex = alea.randInt(0, palettes.length - 1);
const palette = palettes[paletteIndex];
// Pick how many shapes this piece gets
const count = alea.randInt(minCount, maxCount);

for (let i = 0; i < count; i++) {
  // A random spot, keeping 100 units clear of the edges
  const x = alea.randBetween(100, 900);
  const y = alea.randBetween(100, 900);
  const d = alea.randBetween(minSize, maxSize);
  // Pick one color from this piece's palette
  const c = alea.pick(palette);
  if (alea.chance(squareChance)) {
    square(x, y, d, c);
  } else {
    circle(x, y, d, c);
  }
}

alea.ready();
`);

const FEATURES_SNIPPET = `const range = Math.max(1, maxCount - minCount);
const density = count < minCount + range / 3 ? "Sparse" : count < minCount + (range * 2) / 3 ? "Balanced" : "Dense";
alea.features({ Palette: paletteIndex + 1, Density: density });`;

/** Adds Span 6's Palette and Density trait reporting to a Span 5 sketch when not already present. */
export function injectSpan6Features(html: string): string {
    if (/alea\.features\s*\(/.test(html)) return html;
    if (/alea\.ready\s*\(\s*\)\s*;?/.test(html)) {
        return html.replace(/(\s*alea\.ready\s*\(\s*\)\s*;?)/, `\n${FEATURES_SNIPPET}\n$1`);
    }
    return html.replace("</script>", `\n${FEATURES_SNIPPET}\n</script>`);
}

/** Removes alea.ready() for Span 7's broken-capture exercise. */
export function stripAleaReady(html: string): string {
    return html.replace(/\n?[ \t]*alea\.ready\s*\(\s*\)\s*;?[ \t]*(?=\n|$)/g, "");
}

/** Adds alea.ready() back at the end of the sketch script block. */
export function addAleaReady(html: string): string {
    if (/alea\.ready\s*\(\s*\)/.test(html)) return html;
    return html.replace(/(\s*<\/script>)/, "\n\nalea.ready();\n</script>");
}

const SPAN_6_START = injectSpan6Features(SPAN_5_START);
const SPAN_6_REF = injectSpan6Features(SPAN_5_REF);
const SPAN_7_START = stripAleaReady(SPAN_6_START);
const SPAN_7_REF = SPAN_6_REF;
const SPAN_8_START = SPAN_6_START;
const SPAN_8_REF = SPAN_6_REF;

export const BRIDGE_SKETCHES: Record<number, BridgeSketchPair> = {
    1: {
        span: 1,
        start: SPAN_1_START,
        reference: SPAN_1_REF,
        referenceSeed: "oobridge01fixedseed0000000000000000000000000000001",
    },
    2: {
        span: 2,
        start: SPAN_2_START,
        reference: SPAN_2_REF,
        referenceSeed: "oobridge02fixedseed0000000000000000000000000000002",
    },
    3: {
        span: 3,
        start: SPAN_3_START,
        reference: SPAN_3_REF,
        referenceSeed: "oobridge03fixedseed0000000000000000000000000000003",
    },
    4: {
        span: 4,
        start: SPAN_4_START,
        reference: SPAN_4_START,
        // Verified by build-bridge.mts to draw exactly 3 gold squares.
        referenceSeed: "oobridge04goldthree0000000000000000000000000000001",
    },
    5: {
        span: 5,
        start: SPAN_5_START,
        reference: SPAN_5_REF,
        referenceSeed: "oobridge05coralblue0000000000000000000000000000005",
    },
    6: {
        span: 6,
        start: SPAN_6_START,
        reference: SPAN_6_REF,
        referenceSeed: "oobridge06sixteen000000000000000000000000000000006",
        referenceGrid: true,
    },
    7: {
        span: 7,
        start: SPAN_7_START,
        reference: SPAN_7_REF,
        referenceSeed: "oobridge05coralblue0000000000000000000000000000005",
    },
    8: {
        span: 8,
        start: SPAN_8_START,
        reference: SPAN_8_REF,
        referenceSeed: "oobridge05coralblue0000000000000000000000000000005",
    },
};

export function getBridgeSketch(span: number): BridgeSketchPair {
    return BRIDGE_SKETCHES[span] ?? BRIDGE_SKETCHES[1];
}

export { wrapSketch };
