/**
 * The drawing on a Genuary stamp. A stamp is one self-contained SVG string,
 * decided by its kind, its day, its seed and whether it is gold: fixed colors,
 * no ids, no fonts and nothing fetched, so it draws the same inside a page, an
 * image or a token.
 */
import { hashSeed, renderGenerativeSvg, type ArtPalette } from "./genuary-art";

export type StampKind = "made" | "collected";

export interface StampSpec {
    readonly kind: StampKind;
    readonly day: number;
    readonly seed: string;
    readonly gold?: boolean;
}

const INKS: readonly ArtPalette[] = [
    { bg: "#1f3a93", ink: "#f2f5ff", muted: "#a9bcf5", accent: "#ff9a76", brand: "#9fc0ff" },
    { bg: "#0e5a52", ink: "#ecfbf6", muted: "#9ad6c8", accent: "#ffb08a", brand: "#7be8cf" },
    { bg: "#7a1f4f", ink: "#fff0f7", muted: "#e7a9c8", accent: "#ffc08f", brand: "#ff9fd0" },
    { bg: "#f0dcc0", ink: "#33241a", muted: "#8d7358", accent: "#c93a14", brand: "#2f56c4" },
    { bg: "#a93412", ink: "#fff3ec", muted: "#f6b79f", accent: "#ffe0a3", brand: "#ffd0bd" },
    { bg: "#3b2a78", ink: "#f4f0ff", muted: "#bcaeea", accent: "#ff9f7d", brand: "#b9a4ff" },
];
const PAPER = "#fbf7ee";
const PAPER_SHADE = "#d9d0bd";

const FOIL = [
    "#b67a0a",
    "#e0a526",
    "#f7d774",
    "#fff3bf",
    "#f2c14b",
    "#cf9215",
    "#f5d06a",
    "#a86d05",
];
const FOIL_INK: ArtPalette = {
    bg: "#1d1405",
    ink: "#ffe9a8",
    muted: "#c99a3a",
    accent: "#fff6d6",
    brand: "#f2b933",
};

/** Digits as strokes in a 10 by 16 box, so a stamp's number needs no font. */
export const DIGITS = [
    "M5 0a5 5 0 0 1 5 5v6a5 5 0 0 1-10 0V5a5 5 0 0 1 5-5z",
    "M2 3.5L6 0v16",
    "M0 5a5 5 0 0 1 10 0c0 4.5-10 7-10 11h10",
    "M.4 3.4A4.8 4 0 1 1 5 8A5 4 0 1 1 .2 12.6",
    "M7.5 16V0L0 11h10",
    "M9.2 0H1.4L.8 7.4A5 4.6 0 1 1 .2 13",
    "M8.4 0C3 3 0 7 0 11a5 5 0 1 0 5-5C2.4 6 .4 8 0 10.4",
    "M0 0h10L4 16",
    "M5 7.6a3.9 3.8 0 1 1 0-7.6a3.9 3.8 0 0 1 0 7.6a5 4.2 0 1 0 0 8.4a5 4.2 0 0 0 0-8.4z",
    "M1.6 16C7 13 10 9 10 5A5 5 0 1 0 5 10c2.6 0 4.6-2 5-4.4",
] as const;

const r1 = (n: number) => Math.round(n * 10) / 10;

function numeral(n: number, x: number, y: number, height: number, color: string): string {
    const s = height / 16;
    const glyphs = [...String(n)]
        .map((d, i) => `<path transform="translate(${i * 14} 0)" d="${DIGITS[Number(d)]}"/>`)
        .join("");
    return `<g transform="translate(${r1(x)} ${r1(y)}) scale(${Math.round(s * 1000) / 1000})" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${glyphs}</g>`;
}

/** A postage stamp's outline: a square with a row of holes torn along each side. */
function perforatedPath(size: number, inset: number, holes: number): string {
    const step = (size - inset * 2) / holes;
    const r = r1(step * 0.29);
    const gap = (step - r * 2) / 2;
    const side = (dx: number, dy: number) =>
        Array.from({ length: holes }, () => {
            const line = `l${Math.round(dx * gap * 100) / 100} ${Math.round(dy * gap * 100) / 100}`;
            return `${line}a${r} ${r} 0 0 0 ${r1(dx * r * 2)} ${r1(dy * r * 2)}${line}`;
        }).join("");
    return `M${inset} ${inset}${side(1, 0)}${side(0, 1)}${side(-1, 0)}${side(0, -1)}z`;
}

/** A seal's outline: a circle with a scalloped rim. */
function sealPath(size: number, radius: number, scallops: number): string {
    const c = size / 2;
    const at = (i: number) => {
        const a = (i / scallops) * Math.PI * 2;
        return `${r1(c + Math.cos(a) * radius)} ${r1(c + Math.sin(a) * radius)}`;
    };
    const bump = r1((Math.PI * radius) / scallops);
    return `M${at(0)}${Array.from(
        { length: scallops },
        (_, i) => `A${bump} ${bump} 0 0 1 ${at((i + 1) % scallops)}`,
    ).join("")}z`;
}

/** Five points, for the mark that says gold without the color. */
export function starPath(cx: number, cy: number, radius: number): string {
    return `M${Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const r = i % 2 === 0 ? radius : radius * 0.45;
        return `${r1(cx + Math.cos(a) * r)} ${r1(cy + Math.sin(a) * r)}`;
    }).join("L")}z`;
}

const PERFORATED = perforatedPath(100, 2, 10);
export const SEAL = sealPath(100, 45, 26);

/** The seed's drawing, placed in the stamp as its own little window. */
function drawing(
    seed: string,
    palette: ArtPalette,
    box: { x: number; y: number; size: number },
): string {
    return renderGenerativeSvg(hashSeed(seed), { palette, strokeScale: 1.9 }).replace(
        / width="\d+" height="\d+" aria-hidden="true"/,
        ` x="${box.x}" y="${box.y}" width="${box.size}" height="${box.size}"`,
    );
}

/** Foil without a gradient, which would need an id: slanted bands under one another. */
function foil(): string {
    const w = 200 / FOIL.length;
    const bands = FOIL.map(
        (c, i) =>
            `<path d="M${r1(i * w - 50)} 0h${r1(w + 0.6)}l-50 100h${r1(-w - 0.6)}z" fill="${c}"/>`,
    ).join("");
    return bands;
}

function inkOf(seed: string): ArtPalette {
    return INKS[hashSeed(`ink:${seed}`) % INKS.length];
}

const SVG_OPEN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`;

/** How far off straight a stamp was put down, in degrees, up to `most` either way. */
export function tiltOf(seed: string, most: number): number {
    return r1(((hashSeed(`tilt:${seed}`) % 1000) / 500 - 1) * most);
}

export type SlotTone = "today" | "open" | "waiting";

const SLOT_COLORS: Record<SlotTone, { fill: string; stroke: string; number: string }> = {
    today: { fill: "#3d1c12", stroke: "#ff7a55", number: "#ffe3da" },
    open: { fill: "#262a33", stroke: "#9aa1b2", number: "#e6e9f0" },
    waiting: { fill: "#1c1f25", stroke: "#6b7182", number: "#9097a8" },
};

/** Where a day's stamp goes. The number moves to the corner when a seal is on it. */
export function renderSlot({
    day,
    tone,
    sealed,
}: {
    /** Null for a slot any stamp can fill. */
    readonly day: number | null;
    readonly tone: SlotTone;
    readonly sealed: boolean;
}): string {
    const c = SLOT_COLORS[tone];
    const width = ((day ?? 0) > 9 ? 24 : 10) * (28 / 16);
    const number =
        day === null
            ? ""
            : sealed
              ? numeral(day, 17, 14.5, 14, c.number)
              : numeral(day, 50 - width / 2, 36, 28, c.number);
    return `${SVG_OPEN}<path d="${PERFORATED}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${tone === "today" ? 1.8 : 1}"/>${number}</svg>`;
}

export function renderStamp({ kind, day, seed, gold = false }: StampSpec): string {
    const ink = gold ? FOIL_INK : inkOf(seed);
    const parts: string[] = [];
    if (kind === "made") {
        parts.push(
            `<path d="${SEAL}" fill="#e2502a"/>`,
            `<circle cx="50" cy="50" r="43" fill="none" stroke="#fff1ea" stroke-width="1.4"/>`,
            `<circle cx="50" cy="50" r="39" fill="${ink.bg}"/>`,
            drawing(seed, ink, { x: 22, y: 22, size: 56 }),
        );
    } else {
        parts.push(
            // The torn edge's shadow, so a stamp sits on the card and not in it.
            `<path d="${PERFORATED}" transform="translate(0 1.6)" fill="#000" fill-opacity=".28"/>`,
            `<path d="${PERFORATED}" fill="${gold ? FOIL[1] : PAPER}"/>`,
            gold
                ? `<svg x="8" y="8" width="84" height="84" viewBox="0 0 100 100" preserveAspectRatio="none">${foil()}</svg>`
                : `<path d="M8 8h84v84h-84z" fill="none" stroke="${PAPER_SHADE}" stroke-width=".8"/>`,
            `<path d="M11.5 11.5h77v77h-77z" fill="${ink.bg}"/>`,
            // The number and the star keep a strip of their own, clear of the drawing.
            drawing(seed, ink, { x: 18, y: 24, size: 64 }),
            numeral(day, 17, 14.5, 9.5, ink.ink),
        );
        if (gold) parts.push(`<path d="${starPath(81, 19.5, 6)}" fill="${FOIL[3]}"/>`);
    }
    return `${SVG_OPEN}${parts.join("")}</svg>`;
}
