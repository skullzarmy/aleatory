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
 *   02                 format version
 *   00 tt hhhhh        the wallet that earned it: tag and 20 byte key hash,
 *                      as Michelson packs an implicit address
 *   nn ccccc           the name its owner put on it: how many letters, up to
 *                      24, then the letters in ASCII. 00 for no name.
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

export const CARD_FORMAT = 2;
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

const NAME_LETTERS = 24;
/** What `cardName` takes, for whoever typed something else. */
export const NAME_RULE = `Use up to ${NAME_LETTERS} letters, numbers, spaces and . - '`;

/**
 * A name as a card carries it, or null for one it cannot: up to 24 letters,
 * numbers, spaces and . - ' with a letter or a number among them. Empty is a
 * card with no name. The apostrophe a phone's keyboard types counts as one.
 */
export function cardName(typed: string): string | null {
    const name = typed.replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
    if (name === "") return name;
    if (name.length > NAME_LETTERS || !/^[A-Za-z0-9 .'-]+$/.test(name)) return null;
    return /[A-Za-z0-9]/.test(name) ? name : null;
}

/** What a card is called, on its token and to a screen reader. */
export const cardTitle = (name: string) =>
    name ? `${name}'s Genuary Stamp Card` : "Genuary 2027 Stamp Card";

export interface ClaimedCard {
    readonly wallet: string;
    /** What its owner put on it, or empty. */
    readonly name: string;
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

    const name = String.fromCharCode(...take(take(1)[0]));
    if (cardName(name) !== name) throw new Error("not a card: no such name");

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
    return { wallet, name, stamps };
}

export interface CardTally {
    readonly days: number;
    readonly made: number;
    /** Every Collected stamp, the gold ones included. */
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
    B: "M0 0v16h5.8a4.2 4.2 0 0 0 0-8.4H0h5.2a3.8 3.8 0 0 0 0-7.6z",
    C: "M9.8 4A5 5 0 0 0 0 5v6a5 5 0 0 0 9.8 1",
    D: "M0 0v16h4a6 6 0 0 0 6-6V6a6 6 0 0 0-6-6z",
    E: "M10 0H0v16h10M0 8h8",
    F: "M10 0H0v16M0 8h8",
    G: "M9.8 4A5 5 0 0 0 0 5v6a5 5 0 0 0 10 0V8.6H5.6",
    H: "M0 0v16M10 0v16M0 8h10",
    I: "M1.2 0v16",
    J: "M9 0v11a4.5 4.5 0 0 1-9 0",
    K: "M0 0v16M10 0L0 9.5M3.6 6.2L10 16",
    L: "M0 0v16h9.5",
    M: "M0 16V0l5 9 5-9v16",
    N: "M0 16V0l10 16V0",
    O: DIGITS[0],
    P: "M0 16V0h5.6a4.5 4.5 0 0 1 0 9H0",
    Q: "M5 0a5 5 0 0 0-5 5v6a5 5 0 0 0 10 0V5a5 5 0 0 0-5-5zM6 11.5l4.4 5",
    R: "M0 16V0h5.6a4.3 4.3 0 0 1 0 8.6H0M5 8.6L10 16",
    S: "M9.6 3.4C9 1.2 7.2 0 5 0 2.3 0 .4 1.6.4 4c0 5.2 9.3 2.9 9.3 8 0 2.5-2 4-4.7 4C2.4 16 .6 14.7 0 12.4",
    T: "M0 0h10M5 0v16",
    U: "M0 0v11a5 5 0 0 0 10 0V0",
    V: "M0 0l5 16L10 0",
    W: "M0 0l2.5 16L5 5l2.5 11L10 0",
    X: "M0 0l10 16M10 0L0 16",
    Y: "M0 0l5 8.4L10 0M5 8.4V16",
    Z: "M0 0h10L0 16h10",
    "'": "M1.5 0v4",
    ".": "M1.5 15.6v.4",
    "-": "M1.5 8h7",
};
const NARROW: Record<string, number> = { "'": 7, ".": 7, I: 7.9, " ": 10 };
/** From one letter's left edge to the next one's, the gap of 5.5 included. */
const advance = (letter: string) => NARROW[letter] ?? 15.5;
const widthOf = (text: string, height: number) =>
    ([...text].reduce((w, c) => w + advance(c), -5.5) * height) / 16;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Text as strokes, its top left at `x` and `y`. */
function lettering(text: string, x: number, y: number, height: number, color: string): string {
    let pen = 0;
    let glyphs = "";
    for (const c of text) {
        if (c !== " ") {
            glyphs += `<path transform="translate(${r2(pen)} 0)" d="${LETTERS[c] ?? DIGITS[Number(c)]}"/>`;
        }
        pen += advance(c);
    }
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(height / 16)})" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${glyphs}</g>`;
}

const SIZE = 1200;
const MARGIN = 62;
const RIGHT = SIZE - MARGIN;
const COLUMNS = 7;
const PITCH = 156;
const STAMP = 140;
const SEAL = 74;
const SHEET_TOP = 346;
/** A letter's stroke is round and reaches past its box, which starts it in from the stamps' edge. */
const TEXT = MARGIN + 4;

const WHITE = "#fafafa";
const GREY = "#c3c8d4";
const GOLD = "#ffd873";
const ORANGE = "#ff6b47";

/** A drawing set into a larger one, turned about its own middle. */
export function place(svg: string, x: number, y: number, size: number, tilt = 0): string {
    const sized = svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);
    return tilt
        ? `<g transform="rotate(${tilt} ${x + size / 2} ${y + size / 2})">${sized}</g>`
        : sized;
}

/** Whose card it is, what it is, and how much of the month is on it. */
function heading(name: string, days: number): string {
    const ending = (text: string, y: number, height: number, color: string) =>
        lettering(text, RIGHT - widthOf(text, height) - 3, y, height, color);
    const count = String(days);
    const total = `OF ${DAYS} DAYS`;

    const [first, second] = name
        ? [`${name}'s`.toUpperCase(), "GENUARY STAMP CARD"]
        : ["GENUARY", "STAMP CARD"];
    // As large as the line has room for, on the middle of the space it is given.
    const room = RIGHT - TEXT - 56 - Math.max(widthOf(count, 96), widthOf(total, 20));
    const height = Math.min(78, room / widthOf(first, 1));

    return [
        lettering("ALEATORY", TEXT, 72, 18, ORANGE),
        lettering("JANUARY 2027", TEXT + widthOf("ALEATORY", 18) + 26, 72, 18, GREY),
        lettering(first, TEXT, 120 + (78 - height) / 2, height, GOLD),
        lettering(second, TEXT, 226, 34, WHITE),
        lettering("EVERY STAMP WAS EARNED MAKING OR COLLECTING ART", TEXT, 288, 17, GREY),
        ending(count, 100, 96, WHITE),
        ending(total, 238, 20, GREY),
    ].join("");
}

/** What each kind of stamp means and how many there are, in the squares after Day 31. */
function legend({ made, collected, gold }: CardTally): string {
    const x = MARGIN + (DAYS % COLUMNS) * PITCH + 16;
    const top = SHEET_TOP + Math.floor(DAYS / COLUMNS) * PITCH - 2;
    return (
        [
            ["made", made, "MADE", "ART I PUBLISHED", WHITE],
            ["collected", collected, "COLLECTED", "ART I COLLECTED", WHITE],
            ["gold", gold, "ON THE DAY", "THESE GO GOLD", GOLD],
        ] as const
    )
        .map(([kind, n, label, meaning, color], i) => {
            const y = top + i * 50;
            const stamp =
                kind === "made"
                    ? renderStamp({ kind, day: 1, seed: "tally-made" })
                    : renderStamp({
                          kind: "collected",
                          day: 27,
                          seed: `tally-${kind}`,
                          gold: kind === "gold",
                      });
            return (
                place(stamp, x, y, 44) +
                lettering(String(n), x + 62, y + 9, 26, WHITE) +
                lettering(label, x + 122, y + 13, 18, color) +
                lettering(meaning, x + 302, y + 14, 16, GREY)
            );
        })
        .join("");
}

/** The card as one self-contained SVG: 31 days, seven across, and all it takes to read them. */
export function renderCard(card: ClaimedCard): string {
    const tally = cardTally(card);
    const at = (kind: EarnedStamp["kind"], day: number) =>
        card.stamps.find((s) => s.kind === kind && s.day === day);

    const days = Array.from({ length: DAYS }, (_, i) => {
        const day = i + 1;
        const x = MARGIN + (i % COLUMNS) * PITCH;
        const y = SHEET_TOP + Math.floor(i / COLUMNS) * PITCH;
        const collected = at("collected", day);
        const made = at("made", day);
        const base = collected
            ? place(renderStamp(collected), x, y, STAMP, tiltOf(collected.seed, 2.2))
            : place(renderSlot({ day, tone: "waiting", sealed: made !== undefined }), x, y, STAMP);
        const seal = made
            ? place(
                  renderStamp(made),
                  x + STAMP - SEAL + 6,
                  y + STAMP - SEAL + 6,
                  SEAL,
                  tiltOf(made.seed, 14),
              )
            : "";
        return base + seal;
    });

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}"><path d="M0 0h${SIZE}v${SIZE}H0z" fill="#15171b"/><rect x="22" y="22" width="${SIZE - 44}" height="${SIZE - 44}" rx="26" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="2"/>${heading(card.name, tally.days)}${days.join("")}${legend(tally)}</svg>`;
}
