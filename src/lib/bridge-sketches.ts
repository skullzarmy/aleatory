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
    circle(startX + col * spacing, startY + row * spacing, size, color);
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
    circle(startX + col * spacing, startY + row * spacing, size, color);
  }
}

alea.ready();
`);

const SPAN_3_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Palette of colors chosen at random
const colors = ["#e4572e", "#2a9d8f", "#264653", "#e9c46a"];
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
// Maximum random nudge from the grid
const wobble = 0;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    const cx = startX + col * spacing + alea.randBetween(-wobble, wobble);
    const cy = startY + row * spacing + alea.randBetween(-wobble, wobble);
    const d = alea.randBetween(minSize, maxSize);
    circle(cx, cy, d, alea.pick(colors));
  }
}

alea.ready();
`);

const SPAN_3_REF = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Palette of colors chosen at random
const colors = ["#e4572e", "#2a9d8f", "#264653", "#e9c46a"];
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
// Maximum random nudge from the grid
const wobble = 25;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    const cx = startX + col * spacing + alea.randBetween(-wobble, wobble);
    const cy = startY + row * spacing + alea.randBetween(-wobble, wobble);
    const d = alea.randBetween(minSize, maxSize);
    circle(cx, cy, d, alea.pick(colors));
  }
}

alea.ready();
`);

const SPAN_4_START = wrapSketch(`
// Canvas background color
const background = "#f2efe8";
// Palette of colors chosen at random
const colors = ["#e4572e", "#2a9d8f", "#264653", "#e9c46a"];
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
// Maximum random nudge from the grid
const wobble = 25;
// Chance (0 to 1) that a shape becomes a rare gold square
const goldChance = 0.05;

fillBackground(background);

const startX = 500 - ((columns - 1) * spacing) / 2;
const startY = 500 - ((rows - 1) * spacing) / 2;

for (let row = 0; row < rows; row++) {
  for (let col = 0; col < columns; col++) {
    const cx = startX + col * spacing + alea.randBetween(-wobble, wobble);
    const cy = startY + row * spacing + alea.randBetween(-wobble, wobble);
    const d = alea.randBetween(minSize, maxSize);
    if (alea.chance(goldChance)) {
      square(cx, cy, d, "#d4af37");
    } else {
      circle(cx, cy, d, alea.pick(colors));
    }
  }
}

alea.ready();
`);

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
        referenceSeed: "oobridge04goldthree0000000000000000000000000000019",
    },
};

export function getBridgeSketch(span: number): BridgeSketchPair {
    return BRIDGE_SKETCHES[span] ?? BRIDGE_SKETCHES[1];
}

export { wrapSketch };
