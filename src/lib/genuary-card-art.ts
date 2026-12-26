/**
 * A claimed stamp card, drawn from the bytes its token carries.
 *
 * `contract/stamp-card.html` is this module bundled into one file, and that
 * file is stored in the card contract. A drawing of a card therefore stands for
 * the life of the contract once it is deployed, and `genuary-claims.test.ts`
 * holds this file to it.
 *
 * The record, one card:
 *
 *   01                 format version
 *   00 tt hhhhh        the wallet that earned it: tag and 20 byte key hash,
 *                      as Michelson packs an implicit address
 *   then a stamp at a time, by day:
 *     kkkddddd         kind in the top 3 bits, day 1 to 31 in the low 5
 *     kind 0           Made, a day entered by email. Nothing follows.
 *     kind 1           Made. The 20 byte hash of the generator's address.
 *     kind 2           Collected. The 32 byte hash of the operation that
 *                      minted the piece.
 *     kind 3           Collected on the day itself, gold. The same 32 bytes.
 */
import { DIGITS, renderSlot, renderStamp, tiltOf } from "./genuary-stamp-art";
import type { EarnedStamp } from "./genuary-stamps";

export const CARD_FORMAT = 1;
export const STAMP_KINDS = ["emailed", "made", "collected", "gold"] as const;
const PAYLOAD_BYTES = [0, 20, 32, 32] as const;

const WALLET_PREFIXES = [
    [6, 161, 159],
    [6, 161, 161],
    [6, 161, 164],
    [6, 161, 166],
];
const KT1_PREFIX = [2, 90, 121];
const OPERATION_PREFIX = [5, 116];
const DAYS = 31;

/** SHA-256, small enough to live on chain and synchronous everywhere the program runs. */
function sha256(message: readonly number[]): number[] {
    const primes: number[] = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
    const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
    const k = primes.map((p) => frac(Math.cbrt(p)));
    const h = primes.slice(0, 8).map((p) => frac(Math.sqrt(p)));

    const bytes = [...message, 128];
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 7; i >= 0; i--) bytes.push(Math.floor((message.length * 8) / 2 ** (i * 8)) & 255);

    const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
    for (let at = 0; at < bytes.length; at += 64) {
        const w: number[] = [];
        let [a, b, c, d, e, f, g, z] = h;
        for (let i = 0; i < 64; i++) {
            if (i < 16) {
                const j = at + i * 4;
                w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
            } else {
                const x = w[i - 15];
                const y = w[i - 2];
                const s0 = rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
                const s1 = rotr(y, 17) ^ rotr(y, 19) ^ (y >>> 10);
                w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
            }
            const t1 =
                (z +
                    (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) +
                    ((e & f) ^ (~e & g)) +
                    k[i] +
                    w[i]) |
                0;
            const t2 =
                ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            [a, b, c, d, e, f, g, z] = [(t1 + t2) | 0, a, b, c, (d + t1) | 0, e, f, g];
        }
        [a, b, c, d, e, f, g, z].forEach((v, i) => {
            h[i] = (h[i] + v) | 0;
        });
    }
    return h.flatMap((v) => [24, 16, 8, 0].map((s) => (v >>> s) & 255));
}

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58check(payload: readonly number[]): string {
    const bytes = [...payload, ...sha256(sha256(payload)).slice(0, 4)];
    let n = 0n;
    for (const b of bytes) n = n * 256n + BigInt(b);
    let out = "";
    for (; n > 0n; n /= 58n) out = BASE58[Number(n % 58n)] + out;
    return out;
}

export interface ClaimedCard {
    readonly wallet: string;
    readonly stamps: readonly EarnedStamp[];
}

/** Reads a card's record. Throws on anything that is not exactly one. */
export function readCardRecord(hex: string): ClaimedCard {
    if (!/^([0-9a-f]{2})+$/.test(hex)) throw new Error("not a card: not hex");
    const bytes = (hex.match(/../g) ?? []).map((b) => Number.parseInt(b, 16));
    let at = 0;
    const take = (n: number) => {
        if (at + n > bytes.length) throw new Error("not a card: cut short");
        at += n;
        return bytes.slice(at - n, at);
    };

    if (take(1)[0] !== CARD_FORMAT) throw new Error("not a card: unknown format");
    const [implicit, tag] = take(2);
    if (implicit !== 0 || !WALLET_PREFIXES[tag]) throw new Error("not a card: no wallet");
    const wallet = base58check([...WALLET_PREFIXES[tag], ...take(20)]);

    const stamps: EarnedStamp[] = [];
    while (at < bytes.length) {
        const [head] = take(1);
        const kind = head >> 5;
        const day = head & 31;
        if (kind > 3 || day === 0) throw new Error("not a card: unknown stamp");
        const payload = take(PAYLOAD_BYTES[kind]);
        if (kind < 2) {
            const seed = kind === 0 ? `${wallet}:${day}` : base58check([...KT1_PREFIX, ...payload]);
            stamps.push({ kind: "made", day, seed, gold: false });
        } else {
            const seed = base58check([...OPERATION_PREFIX, ...payload]);
            stamps.push({ kind: "collected", day, seed, gold: kind === 3 });
        }
    }
    return { wallet, stamps };
}

export interface CardTally {
    readonly days: number;
    readonly made: number;
    readonly collected: number;
    readonly gold: number;
}

export function cardTally({ stamps }: ClaimedCard): CardTally {
    return {
        days: new Set(stamps.map((s) => s.day)).size,
        made: stamps.filter((s) => s.kind === "made").length,
        collected: stamps.filter((s) => s.kind === "collected").length,
        gold: stamps.filter((s) => s.gold).length,
    };
}

/** Capitals in the same strokes and the same 10 by 16 box as the stamps' digits. */
const LETTERS: Record<string, string> = {
    A: "M0 16L5 0l5 16M1.9 10.5h6.2",
    E: "M10 0H0v16h10M0 8h8",
    G: "M9.8 4A5 5 0 0 0 0 5v6a5 5 0 0 0 10 0V8.6H5.6",
    L: "M0 0v16h9.5",
    N: "M0 16V0l10 16V0",
    O: DIGITS[0],
    R: "M0 16V0h5.6a4.3 4.3 0 0 1 0 8.6H0M5 8.6L10 16",
    T: "M0 0h10M5 0v16",
    U: "M0 0v11a5 5 0 0 0 10 0V0",
    Y: "M0 0l5 8.4L10 0M5 8.4V16",
    "/": "M9 0L1 16",
};
const ADVANCE = 15.5;
const SPACE = 9;

function lettering(text: string, x: number, y: number, height: number, color: string): string {
    let pen = 0;
    let glyphs = "";
    for (const c of text) {
        if (c === " ") {
            pen += SPACE;
            continue;
        }
        glyphs += `<path transform="translate(${pen} 0)" d="${LETTERS[c] ?? DIGITS[Number(c)]}"/>`;
        pen += ADVANCE;
    }
    return `<g transform="translate(${x} ${y}) scale(${height / 16})" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${glyphs}</g>`;
}

const widthOf = (text: string, height: number) =>
    ((text.length - 1) * ADVANCE + 10) * (height / 16);

const SIZE = 1000;
const MARGIN = 62;
const PITCH = 150;
const STAMP = 126;
const SEAL = 70;

/** A drawing set into a larger one, turned about its own middle. */
export function place(svg: string, x: number, y: number, size: number, tilt = 0): string {
    const sized = svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
    return tilt
        ? `<g transform="rotate(${tilt} ${x + size / 2} ${y + size / 2})">${sized}</g>`
        : sized;
}

/** The card as one self-contained SVG: 31 days on a square sheet, six across. */
export function renderCard(card: ClaimedCard): string {
    const tally = cardTally(card);
    const at = (kind: EarnedStamp["kind"], day: number) =>
        card.stamps.find((s) => s.kind === kind && s.day === day);

    // The title takes five places, so 31 days fill the rest of a 6 by 6 sheet.
    const count = `${tally.days}/${DAYS}`;
    const right = MARGIN + PITCH * 4 + STAMP;
    const icon = 44;
    const tallies = [
        { stamp: renderStamp({ kind: "made", day: 1, seed: "tally-made" }), n: tally.made },
        {
            stamp: renderStamp({ kind: "collected", day: 27, seed: "tally-collected" }),
            n: tally.collected,
        },
        {
            stamp: renderStamp({ kind: "collected", day: 27, seed: "tally-gold", gold: true }),
            n: tally.gold,
        },
    ];
    const head = [
        lettering("ALEATORY", MARGIN + 2, MARGIN + 4, 15, "#ff6b47"),
        lettering("GENUARY 2027", MARGIN + 2, MARGIN + 34, 34, "#fafafa"),
        ...tallies.map(
            ({ stamp, n }, i) =>
                place(stamp, MARGIN + i * 132, MARGIN + STAMP - icon + 2, icon) +
                lettering(
                    String(n),
                    MARGIN + i * 132 + icon + 12,
                    MARGIN + STAMP - icon + 12,
                    24,
                    "#c3c8d4",
                ),
        ),
        lettering(count, right - widthOf(count, 60), MARGIN + 34, 60, "#fafafa"),
    ];

    const days = Array.from({ length: DAYS }, (_, i) => {
        const day = i + 1;
        const cell = i + 5;
        const x = MARGIN + (cell % 6) * PITCH;
        const y = MARGIN + Math.floor(cell / 6) * PITCH;
        const collected = at("collected", day);
        const made = at("made", day);
        const base = collected
            ? place(renderStamp(collected), x, y, STAMP, tiltOf(collected.seed, 2.2))
            : place(renderSlot({ day, tone: "waiting", sealed: made !== undefined }), x, y, STAMP);
        const seal = made
            ? place(
                  renderStamp(made),
                  x + STAMP - SEAL + 7,
                  y + STAMP - SEAL + 7,
                  SEAL,
                  tiltOf(made.seed, 14),
              )
            : "";
        return base + seal;
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><path d="M0 0h${SIZE}v${SIZE}H0z" fill="#15171b"/><rect x="20" y="20" width="${SIZE - 40}" height="${SIZE - 40}" rx="22" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="2"/>${head.join("")}${days.join("")}</svg>`;
}
