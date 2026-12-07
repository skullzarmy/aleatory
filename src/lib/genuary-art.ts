/**
 * Deterministic seeded generative art engine for Genuary 2027.
 * Powers the 31-day SVG tiles, the homepage banner swatch, the Open Graph card,
 * and the lightweight live hero canvas (< 2ms/frame).
 */

export interface ArtPalette {
    readonly bg: string;
    readonly ink: string;
    readonly muted: string;
    readonly accent: string;
    readonly brand: string;
}

export const ART_PALETTE_DARK: ArtPalette = {
    bg: "#17181c",
    ink: "#f4f5f7",
    muted: "#525666",
    accent: "#ff6b47",
    brand: "#6084e9",
};

export const ART_PALETTE_LIGHT: ArtPalette = {
    bg: "#ffffff",
    ink: "#17181c",
    muted: "#9ca3b5",
    accent: "#b93314",
    brand: "#3c67dd",
};

/** CSS-variable palette for Genuary pages (vermilion event accent + Aleatory blue). */
export const ART_PALETTE_CSS: ArtPalette = {
    bg: "transparent",
    ink: "hsl(var(--foreground))",
    muted: "hsl(var(--muted-foreground))",
    accent: "hsl(var(--genuary))",
    brand: "#3c67dd",
};

/** Evergreen Aleatory brand palette (royal blue + ink, no Genuary orange). */
export const ART_PALETTE_ALEA_CSS: ArtPalette = {
    bg: "transparent",
    ink: "hsl(var(--foreground))",
    muted: "hsl(var(--muted-foreground))",
    accent: "#3c67dd",
    brand: "#6084e9",
};

/** FNV-1a 32-bit string hash into a non-zero uint32 seed. */
export function hashSeed(input: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
}

/** Mulberry32 deterministic PRNG returning floats in [0, 1). */
export function createPrng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Formats a numeric seed as a short lowercase hex string for display. */
export function formatSeedHex(seed: number): string {
    return `0x${(seed >>> 0).toString(16).padStart(8, "0")}`;
}

export function randomSeed(): number {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0] || 1;
    }
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 || 1;
}

export function dayArtSeed(day: number): number {
    return hashSeed(`aleatory-genuary-2027-day-${String(day).padStart(2, "0")}`);
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Generates deterministic minimalist plotter-style SVG markup for a square viewBox.
 * Six distinct algorithmic families cycle across seeds so every day tile reads as
 * its own generative study while sharing one visual grammar.
 */
export function renderGenerativeSvg(
    seed: number,
    options: {
        size?: number;
        palette?: ArtPalette;
        family?: number;
        strokeScale?: number;
    } = {},
): string {
    const size = options.size ?? 120;
    const palette = options.palette ?? ART_PALETTE_CSS;
    const strokeScale = options.strokeScale ?? 1;
    const rand = createPrng(seed);
    const family = options.family ?? Math.floor(rand() * 6);
    const parts: string[] = [];

    if (palette.bg !== "transparent") {
        parts.push(`<rect width="${size}" height="${size}" fill="${palette.bg}"/>`);
    }

    const pickColor = (biasAccent = 0.24) => {
        const u = rand();
        if (u < biasAccent) return palette.accent;
        if (u < biasAccent + 0.24) return palette.brand;
        return palette.ink;
    };

    const pad = size * 0.1;
    const span = size - pad * 2;
    const sw = r2(1.4 * strokeScale);

    if (family === 0) {
        // Harmonic flow ribbons
        const lines = 7 + Math.floor(rand() * 5);
        const freq = 1.2 + rand() * 1.8;
        const phase = rand() * Math.PI * 2;
        const amp = span * (0.08 + rand() * 0.12);
        const accentIndex = Math.floor(rand() * lines);
        for (let i = 0; i < lines; i++) {
            const y0 = pad + (span * i) / (lines - 1);
            const pts: string[] = [];
            for (let s = 0; s <= 12; s++) {
                const t = s / 12;
                const x = pad + t * span;
                const y =
                    y0 +
                    Math.sin(t * Math.PI * freq + phase + i * 0.45) * amp +
                    Math.cos(t * Math.PI * 2 - i * 0.3) * (amp * 0.35);
                pts.push(`${s === 0 ? "M" : "L"}${r2(x)} ${r2(y)}`);
            }
            const stroke =
                i === accentIndex ? palette.accent : i % 3 === 0 ? palette.brand : palette.ink;
            const op = i === accentIndex ? 0.95 : 0.42 + (i / lines) * 0.4;
            parts.push(
                `<path d="${pts.join(" ")}" fill="none" stroke="${stroke}" stroke-width="${
                    i === accentIndex ? r2(sw * 1.6) : sw
                }" stroke-opacity="${r2(op)}" stroke-linecap="round"/>`,
            );
        }
    } else if (family === 1) {
        // Interrupted concentric arcs
        const cx = size * (0.35 + rand() * 0.3);
        const cy = size * (0.35 + rand() * 0.3);
        const rings = 5 + Math.floor(rand() * 4);
        const accentRing = Math.floor(rand() * rings);
        for (let i = 0; i < rings; i++) {
            const rad = size * (0.12 + (i / rings) * 0.36);
            const start = rand() * Math.PI * 2;
            const sweep = Math.PI * (0.55 + rand() * 1.15);
            const x1 = cx + Math.cos(start) * rad;
            const y1 = cy + Math.sin(start) * rad;
            const x2 = cx + Math.cos(start + sweep) * rad;
            const y2 = cy + Math.sin(start + sweep) * rad;
            const large = sweep > Math.PI ? 1 : 0;
            const stroke =
                i === accentRing ? palette.accent : i % 2 === 0 ? palette.ink : palette.brand;
            parts.push(
                `<path d="M${r2(x1)} ${r2(y1)} A${r2(rad)} ${r2(rad)} 0 ${large} 1 ${r2(x2)} ${r2(y2)}" fill="none" stroke="${stroke}" stroke-width="${
                    i === accentRing ? r2(sw * 1.7) : sw
                }" stroke-opacity="${i === accentRing ? 0.95 : 0.65}" stroke-linecap="round"/>`,
            );
        }
        parts.push(
            `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(size * 0.032)}" fill="${palette.accent}"/>`,
        );
    } else if (family === 2) {
        // Molnar-inspired perturbed square grid
        const cols = 4;
        const cell = span / cols;
        const jitter = cell * (0.14 + rand() * 0.14);
        const accentCell = Math.floor(rand() * (cols * cols));
        for (let row = 0; row < cols; row++) {
            for (let col = 0; col < cols; col++) {
                const idx = row * cols + col;
                const x = pad + col * cell + (rand() - 0.5) * jitter;
                const y = pad + row * cell + (rand() - 0.5) * jitter;
                const s = cell * (0.64 + rand() * 0.24);
                const rot = (rand() - 0.5) * 26;
                const cx = x + s / 2;
                const cy = y + s / 2;
                const isAcc = idx === accentCell;
                const stroke = isAcc ? palette.accent : idx % 5 === 0 ? palette.brand : palette.ink;
                parts.push(
                    `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(s)}" height="${r2(s)}" fill="${
                        isAcc ? palette.accent : "none"
                    }" fill-opacity="${isAcc ? 0.22 : 0}" stroke="${stroke}" stroke-width="${
                        isAcc ? r2(sw * 1.4) : sw
                    }" stroke-opacity="${isAcc ? 0.95 : 0.62}" transform="rotate(${r2(rot)} ${r2(cx)} ${r2(cy)})"/>`,
                );
            }
        }
    } else if (family === 3) {
        // Truchet quarter-arc tiling
        const cols = 4;
        const cell = span / cols;
        const half = cell / 2;
        for (let row = 0; row < cols; row++) {
            for (let col = 0; col < cols; col++) {
                const x = pad + col * cell;
                const y = pad + row * cell;
                const flip = rand() > 0.5;
                const stroke = pickColor(0.2);
                const op = stroke === palette.accent ? 0.92 : 0.65;
                if (flip) {
                    parts.push(
                        `<path d="M${r2(x + half)} ${r2(y)} A${r2(half)} ${r2(half)} 0 0 1 ${r2(x)} ${r2(y + half)} M${r2(x + cell)} ${r2(y + half)} A${r2(half)} ${r2(half)} 0 0 1 ${r2(x + half)} ${r2(y + cell)}" fill="none" stroke="${stroke}" stroke-width="${r2(sw * 1.15)}" stroke-opacity="${op}" stroke-linecap="round"/>`,
                    );
                } else {
                    parts.push(
                        `<path d="M${r2(x + half)} ${r2(y)} A${r2(half)} ${r2(half)} 0 0 0 ${r2(x + cell)} ${r2(y + half)} M${r2(x)} ${r2(y + half)} A${r2(half)} ${r2(half)} 0 0 0 ${r2(x + half)} ${r2(y + cell)}" fill="none" stroke="${stroke}" stroke-width="${r2(sw * 1.15)}" stroke-opacity="${op}" stroke-linecap="round"/>`,
                    );
                }
            }
        }
    } else if (family === 4) {
        // Radial starburst chords
        const cx = size / 2;
        const cy = size / 2;
        const rays = 14 + Math.floor(rand() * 10);
        const innerR = size * (0.08 + rand() * 0.08);
        const accentRay = Math.floor(rand() * rays);
        for (let i = 0; i < rays; i++) {
            const a = (i / rays) * Math.PI * 2 + (rand() - 0.5) * 0.09;
            const outerR = size * (0.24 + rand() * 0.21);
            const x1 = cx + Math.cos(a) * innerR;
            const y1 = cy + Math.sin(a) * innerR;
            const x2 = cx + Math.cos(a) * outerR;
            const y2 = cy + Math.sin(a) * outerR;
            const isAcc = i === accentRay || i === (accentRay + 1) % rays;
            const stroke = isAcc ? palette.accent : i % 4 === 0 ? palette.brand : palette.ink;
            parts.push(
                `<line x1="${r2(x1)}" y1="${r2(y1)}" x2="${r2(x2)}" y2="${r2(y2)}" stroke="${stroke}" stroke-width="${
                    isAcc ? r2(sw * 1.5) : sw
                }" stroke-opacity="${isAcc ? 0.95 : 0.58}" stroke-linecap="round"/>`,
            );
            if (isAcc) {
                parts.push(
                    `<circle cx="${r2(x2)}" cy="${r2(y2)}" r="${r2(size * 0.025)}" fill="${palette.accent}"/>`,
                );
            }
        }
    } else {
        // Recursive-feel geometric subdivisions
        const rects: Array<[number, number, number, number]> = [[pad, pad, span, span]];
        for (let step = 0; step < 6; step++) {
            const idx = Math.floor(rand() * rects.length);
            const [x, y, w, h] = rects.splice(idx, 1)[0];
            const splitV = w > h ? true : h > w ? false : rand() > 0.5;
            const ratio = 0.32 + rand() * 0.36;
            if (splitV) {
                const w1 = w * ratio;
                rects.push([x, y, w1, h], [x + w1, y, w - w1, h]);
            } else {
                const h1 = h * ratio;
                rects.push([x, y, w, h1], [x, y + h1, w, h - h1]);
            }
        }
        const accentIdx = Math.floor(rand() * rects.length);
        const brandIdx = (accentIdx + 2) % rects.length;
        rects.forEach(([x, y, w, h], i) => {
            const isAcc = i === accentIdx;
            const isBrand = i === brandIdx;
            parts.push(
                `<rect x="${r2(x + 1.5)}" y="${r2(y + 1.5)}" width="${r2(Math.max(2, w - 3))}" height="${r2(Math.max(2, h - 3))}" fill="${
                    isAcc ? palette.accent : isBrand ? palette.brand : "none"
                }" fill-opacity="${isAcc ? 0.28 : isBrand ? 0.16 : 0}" stroke="${
                    isAcc ? palette.accent : isBrand ? palette.brand : palette.ink
                }" stroke-width="${sw}" stroke-opacity="${isAcc ? 0.95 : 0.58}"/>`,
            );
        });
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${parts.join("")}</svg>`;
}

/** Wide generative backdrop SVG for the 1200x630 Open Graph card. */
export function renderOgGenerativeSvg(seed: number): string {
    const w = 1200;
    const h = 630;
    const rand = createPrng(seed);
    const parts: string[] = [];

    // Subtle plotter coordinate grid on right half
    for (let x = 560; x <= 1160; x += 60) {
        parts.push(
            `<line x1="${x}" y1="40" x2="${x}" y2="590" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1"/>`,
        );
    }
    for (let y = 40; y <= 590; y += 60) {
        parts.push(
            `<line x1="560" y1="${y}" x2="1160" y2="${y}" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1"/>`,
        );
    }

    // Concentric orbital arcs centered on right side
    const cx = 890;
    const cy = 315;
    for (let i = 0; i < 9; i++) {
        const rad = 70 + i * 28;
        const start = rand() * Math.PI * 2;
        const sweep = Math.PI * (0.65 + rand() * 1.1);
        const x1 = cx + Math.cos(start) * rad;
        const y1 = cy + Math.sin(start) * rad;
        const x2 = cx + Math.cos(start + sweep) * rad;
        const y2 = cy + Math.sin(start + sweep) * rad;
        const large = sweep > Math.PI ? 1 : 0;
        const stroke = i === 2 || i === 6 ? "#ff6b47" : i % 3 === 0 ? "#6084e9" : "#fafafa";
        const op = i === 2 || i === 6 ? 0.92 : 0.25 + (i % 3) * 0.14;
        parts.push(
            `<path d="M${r2(x1)} ${r2(y1)} A${rad} ${rad} 0 ${large} 1 ${r2(x2)} ${r2(y2)}" fill="none" stroke="${stroke}" stroke-width="${
                i === 2 ? 3.5 : 2
            }" stroke-opacity="${r2(op)}" stroke-linecap="round"/>`,
        );
    }

    // Harmonic flow ribbons weaving across the right composition
    const freq = 1.6 + rand() * 0.9;
    const phase = rand() * Math.PI * 2;
    for (let i = 0; i < 16; i++) {
        const y0 = 70 + i * 32;
        const pts: string[] = [];
        for (let s = 0; s <= 18; s++) {
            const t = s / 18;
            const x = 520 + t * 680;
            const y =
                y0 +
                Math.sin(t * Math.PI * freq + phase + i * 0.28) * 34 +
                Math.cos(t * Math.PI * 2.4 - i * 0.2) * 14;
            pts.push(`${s === 0 ? "M" : "L"}${r2(x)} ${r2(y)}`);
        }
        const stroke = i === 5 || i === 11 ? "#ff6b47" : i % 4 === 0 ? "#6084e9" : "#fafafa";
        const op = i === 5 || i === 11 ? 0.9 : 0.16 + (i % 4) * 0.08;
        parts.push(
            `<path d="${pts.join(" ")}" fill="none" stroke="${stroke}" stroke-width="${
                i === 5 ? 2.8 : 1.5
            }" stroke-opacity="${r2(op)}" stroke-linecap="round"/>`,
        );
    }

    // Accent anchor nodes
    for (let i = 0; i < 5; i++) {
        const a = rand() * Math.PI * 2;
        const rad = 98 + i * 44;
        const nx = cx + Math.cos(a) * rad;
        const ny = cy + Math.sin(a) * rad;
        parts.push(
            `<circle cx="${r2(nx)}" cy="${r2(ny)}" r="${i === 0 ? 7 : 4.5}" fill="#ff6b47"/>`,
        );
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${parts.join("")}</svg>`;
}

export interface HeroSketchParams {
    readonly ribbons: Array<{
        yNorm: number;
        freq: number;
        phase: number;
        amp: number;
        speed: number;
        role: "ink" | "brand" | "accent";
        width: number;
        alpha: number;
    }>;
    readonly arcs: Array<{
        rNorm: number;
        start: number;
        sweep: number;
        speed: number;
        role: "ink" | "brand" | "accent";
        width: number;
        alpha: number;
    }>;
    readonly centerXNorm: number;
    readonly centerYNorm: number;
    readonly gridTilt: number;
}

/** Precomputes lightweight parameters for a seeded hero canvas sketch. */
export function buildHeroSketch(seed: number): HeroSketchParams {
    const rand = createPrng(seed);
    const ribbons: HeroSketchParams["ribbons"] = [];
    const ribbonCount = 24;
    const accentA = Math.floor(rand() * 10) + 4;
    const accentB = Math.floor(rand() * 8) + 14;

    for (let i = 0; i < ribbonCount; i++) {
        const isAcc = i === accentA || i === accentB;
        const role = isAcc ? "accent" : i % 4 === 0 ? "brand" : "ink";
        ribbons.push({
            yNorm: 0.08 + (i / (ribbonCount - 1)) * 0.84,
            freq: 1.1 + rand() * 1.4,
            phase: rand() * Math.PI * 2,
            amp: 0.035 + rand() * 0.055,
            speed: (0.28 + rand() * 0.42) * (rand() > 0.5 ? 1 : -1),
            role,
            width: isAcc ? 2.4 : role === "brand" ? 1.5 : 1.1,
            alpha: isAcc ? 0.92 : role === "brand" ? 0.45 : 0.16 + (i % 5) * 0.05,
        });
    }

    const arcs: HeroSketchParams["arcs"] = [];
    const arcCount = 10;
    const accentArc = Math.floor(rand() * arcCount);
    for (let i = 0; i < arcCount; i++) {
        const isAcc = i === accentArc || i === (accentArc + 4) % arcCount;
        const role = isAcc ? "accent" : i % 3 === 0 ? "brand" : "ink";
        arcs.push({
            rNorm: 0.12 + i * 0.052,
            start: rand() * Math.PI * 2,
            sweep: Math.PI * (0.45 + rand() * 1.1),
            speed: (0.06 + rand() * 0.14) * (i % 2 === 0 ? 1 : -1),
            role,
            width: isAcc ? 2.4 : 1.3,
            alpha: isAcc ? 0.9 : role === "brand" ? 0.45 : 0.22,
        });
    }

    return {
        ribbons,
        arcs,
        centerXNorm: 0.66 + rand() * 0.14,
        centerYNorm: 0.44 + rand() * 0.16,
        gridTilt: (rand() - 0.5) * 0.12,
    };
}

/**
 * Draws one frame of the seeded generative hero onto a 2D canvas context.
 * Uses pure path primitives and ~24 ribbons + 10 orbital arcs (< 1.5ms/frame).
 */
export function drawHeroFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    sketch: HeroSketchParams,
    palette: ArtPalette,
    timeSec: number,
): void {
    ctx.clearRect(0, 0, width, height);

    const colorFor = (role: "ink" | "brand" | "accent") =>
        role === "accent" ? palette.accent : role === "brand" ? palette.brand : palette.ink;

    // Subtle architectural plotter grid
    const step = Math.max(44, Math.round(Math.min(width, height) / 9));
    ctx.save();
    ctx.strokeStyle = palette.muted;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
    }
    for (let y = step; y < height; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.restore();

    // Harmonic flow-field ribbons
    const segments = 18;
    const startX = width * 0.18;
    const spanX = width * 0.86;
    for (const r of sketch.ribbons) {
        ctx.beginPath();
        const baseY = r.yNorm * height;
        const amp = r.amp * height;
        const drift = timeSec * r.speed;
        for (let s = 0; s <= segments; s++) {
            const t = s / segments;
            const x = startX + t * spanX;
            const envelope = Math.sin(t * Math.PI);
            const y =
                baseY +
                Math.sin(t * Math.PI * r.freq + r.phase + drift) * amp * (0.45 + 0.55 * envelope) +
                Math.cos(t * Math.PI * 2.2 - drift * 0.65 + r.phase) * (amp * 0.35);
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = colorFor(r.role);
        ctx.globalAlpha = r.alpha;
        ctx.lineWidth = r.width;
        ctx.lineCap = "round";
        ctx.stroke();
    }

    // Concentric orbital arcs and anchor dots
    const cx = width * sketch.centerXNorm;
    const cy = height * sketch.centerYNorm;
    const scale = Math.min(width, height);
    for (const a of sketch.arcs) {
        const radius = a.rNorm * scale;
        const start = a.start + timeSec * a.speed;
        const end = start + a.sweep;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, start, end);
        ctx.strokeStyle = colorFor(a.role);
        ctx.globalAlpha = a.alpha;
        ctx.lineWidth = a.width;
        ctx.lineCap = "round";
        ctx.stroke();

        if (a.role === "accent") {
            const dx = cx + Math.cos(end) * radius;
            const dy = cy + Math.sin(end) * radius;
            ctx.beginPath();
            ctx.arc(dx, dy, 4, 0, Math.PI * 2);
            ctx.fillStyle = palette.accent;
            ctx.globalAlpha = 0.95;
            ctx.fill();
        }
    }

    // Center focal ring
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.globalAlpha = 0.95;
    ctx.fill();
    ctx.globalAlpha = 1;
}
