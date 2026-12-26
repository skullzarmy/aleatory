/**
 * Genuary 2027 event configuration, funnel copy, countdown, and tag matching helpers.
 */
import { cleanTags } from "@provider/metadata";
import { isBlockedGenerator } from "./blocklist";
import { BRAND } from "./config";
import { COST_PER_BYTE, ORIGINATION_OVERHEAD_BYTES } from "./plan";
import { formatTez } from "./utils";

export const GENUARY_YEAR = 2027;
export const GENUARY_DAYS = 31;
export const GENUARY_TAG = "genuary27";
/** Event tags that enter a piece. Either one counts in full; Studio adds `genuary27`. */
export const GENUARY_ENTRY_TAGS = ["genuary27", "genuary2027"] as const;
export const GENUARY_DAY_PREFIX = "day-";
export const GENUARY_ROUTE = "/genuary";
export const GENUARY_BANNER_DISMISS_KEY = "aleatory:genuary-2027-banner-dismissed";

/**
 * Storage burn range for a typical small sketch (2 KB to 10 KB, matching the
 * starter kits at ~7.5 to 9.8 KB), derived from `src/lib/plan.ts`.
 */
const TYPICAL_SKETCH_MIN_BYTES = 2_000;
const TYPICAL_SKETCH_MAX_BYTES = 10_000;

export function typicalPublishCostRangeTez(): { readonly min: string; readonly max: string } {
    const minMutez = (ORIGINATION_OVERHEAD_BYTES + TYPICAL_SKETCH_MIN_BYTES) * COST_PER_BYTE;
    const maxMutez = (ORIGINATION_OVERHEAD_BYTES + TYPICAL_SKETCH_MAX_BYTES) * COST_PER_BYTE;
    return { min: formatTez(minMutez), max: formatTez(maxMutez) };
}

const PUBLISH_COST = typicalPublishCostRangeTez();

export type GenuaryAwardId = "week-1" | "week-2" | "week-3" | "week-4" | "grand";

export interface GenuaryAwardSchedule {
    readonly id: GenuaryAwardId;
    readonly label: string;
    readonly startDay: number;
    readonly endDay: number;
    readonly votingStartIso: string;
    readonly votingEndIso: string;
    readonly announceDateLabel: string;
    readonly prizeTez: number;
}

export const GENUARY_DAILY_PRIZE_TEZ = 31;
export const GENUARY_WEEKLY_PRIZE_TEZ = 250;
export const GENUARY_GRAND_PRIZE_TEZ = 1_000;

export const GENUARY_AWARDS: readonly GenuaryAwardSchedule[] = [
    {
        id: "week-1",
        label: "Week 1",
        startDay: 1,
        endDay: 7,
        votingStartIso: "2027-01-08T00:00:00Z",
        votingEndIso: "2027-01-11T00:00:00Z",
        announceDateLabel: "January 11",
        prizeTez: GENUARY_WEEKLY_PRIZE_TEZ,
    },
    {
        id: "week-2",
        label: "Week 2",
        startDay: 8,
        endDay: 14,
        votingStartIso: "2027-01-15T00:00:00Z",
        votingEndIso: "2027-01-18T00:00:00Z",
        announceDateLabel: "January 18",
        prizeTez: GENUARY_WEEKLY_PRIZE_TEZ,
    },
    {
        id: "week-3",
        label: "Week 3",
        startDay: 15,
        endDay: 21,
        votingStartIso: "2027-01-22T00:00:00Z",
        votingEndIso: "2027-01-25T00:00:00Z",
        announceDateLabel: "January 25",
        prizeTez: GENUARY_WEEKLY_PRIZE_TEZ,
    },
    {
        id: "week-4",
        label: "Week 4",
        startDay: 22,
        endDay: 31,
        votingStartIso: "2027-02-01T00:00:00Z",
        votingEndIso: "2027-02-04T00:00:00Z",
        announceDateLabel: "February 4",
        prizeTez: GENUARY_WEEKLY_PRIZE_TEZ,
    },
    {
        id: "grand",
        label: "Grand prize",
        startDay: 1,
        endDay: 31,
        votingStartIso: "2027-02-04T00:00:00Z",
        votingEndIso: "2027-02-08T00:00:00Z",
        announceDateLabel: "February 8",
        prizeTez: GENUARY_GRAND_PRIZE_TEZ,
    },
] as const;

export const GENUARY_FREE_ENTRY_COPY =
    "Free entry to the daily draw: email genuary27@aleatory.art with the subject \"Genuary Day N\", your Tezos address and a link to a work you made for that day's theme, before that day's cutoff (00:00 UTC the next day). One free entry per person per event day. Free entries are drawn exactly like published entries. Weekly picks and the grand prize are judged on published work.";

export const GENUARY_DAILY_DRAW_COPY =
    "Each day's winner is drawn at random from all valid entries for that UTC day, including free entries received by email. The winner is posted here once the draw is recorded.";

export interface GenuaryPrizeTier {
    readonly id: "daily" | "weekly" | "grand";
    readonly label: string;
    readonly summary: string;
    /** In XTZ. */
    readonly amount: string;
}

export interface GenuaryWeek {
    readonly week: 1 | 2 | 3 | 4;
    readonly label: string;
    readonly range: string;
    readonly startDay: number;
    readonly endDay: number;
}

export interface GenuaryCredit {
    readonly name: string;
    readonly role: string;
    readonly href: string;
    readonly linkLabel: string;
    readonly external: boolean;
}

export interface GenuaryFollowLink {
    readonly label: string;
    readonly href: string;
}

export interface GenuaryStep {
    readonly number: string;
    readonly title: string;
    readonly body: string;
}

export interface GenuaryFaqItem {
    readonly id: string;
    readonly question: string;
    /** An amount of XTZ that opens the answer. */
    readonly xtz?: string;
    readonly answer: string;
    readonly link?: { readonly label: string; readonly href: string; readonly external?: boolean };
}

export const GENUARY = {
    year: GENUARY_YEAR,
    days: GENUARY_DAYS,
    route: GENUARY_ROUTE,
    tag: GENUARY_TAG,
    dayTagPrefix: GENUARY_DAY_PREFIX,
    startsAtIso: "2027-01-01T00:00:00Z",
    endsAtIso: "2027-02-01T00:00:00Z",
    dateRange: "Jan 1–31",
    startLabel: "Jan 1, 2027 · 00:00 UTC",
    bannerDismissKey: GENUARY_BANNER_DISMISS_KEY,
    /** Switch on once `/genuary/rules` is published. */
    showRules: true as boolean,
    /** Switch on once the Collector's Cup rules are published. */
    showCup: true as boolean,
    rules: {
        href: "/genuary/rules",
        prefix: "No purchase necessary.",
        linkLabel: "See the official rules.",
    },
    /** Marks a generator, and every piece from it, as a Genuary entry wherever it shows. */
    entryBadge: {
        label: "Genuary · Day {day}",
        srLabel: "Genuary {year} entry, Day {day}",
        cupLine: "Collecting a piece from this generator counts toward the Collector's Cup.",
        cupLinkLabel: "How the Cup works",
    },
    /** A day whose theme is carried forward in someone's memory (Day 1: Piero's prompt). */
    tribute: {
        inMemory: "In memory of {name}",
        alsoAccepted: "Also welcome: {title}",
        /** Shown once under Day 1's theme. */
        explainer:
            "Day 1’s theme is Piero’s One color, one shape, carried forward in his memory from Genuary 2026. Genuary 2027’s own Day 1 theme, No AI could do this, is also welcome, and counts in full as a Day 1 entry.",
    },

    /** Studio hints for tags that mention Genuary without the entry tag. */
    studio: {
        lookalikeToggleHint: `Your tags mention Genuary. Entries carry the tag genuary27 or genuary2027, so tick the box above to add one.`,
        lookalikeReminder: `Genuary entries carry the tag genuary27 or genuary2027. Add one to your tags to enter this piece.`,
    },

    /** Public specs, partner handles, and follow URLs. */
    links: {
        tagSpec: "/docs/genuary-tags",
        drawSpec: "/docs/genuary-draw",
        // Primary channel where daily prompts are posted; swap here if needed.
        dailyPromptsHref: BRAND.x,
        artOnTezos: {
            name: "Art on Tezos",
            handle: "@artontezos_",
            href: "https://x.com/artontezos_",
        },
    },

    follow: [
        { label: "X", href: BRAND.x },
        { label: "Bluesky", href: BRAND.bluesky },
        { label: "Discord", href: BRAND.discord },
        { label: "TezCity", href: BRAND.tezcity },
    ] as readonly GenuaryFollowLink[],

    meta: {
        title: `Genuary ${GENUARY_YEAR}`,
        description: `A daily generative art theme in January on ${BRAND.name}. Make something, publish on chain, win from 3,400 XTZ in prizes.`,
        ogAlt: `Genuary ${GENUARY_YEAR} on ${BRAND.name}, Jan 1–31`,
        ogTagline: `on ${BRAND.name} · Jan 1–31 · Daily themes on Tezos`,
        ogFooter: "Supported by Art on Tezos",
    },

    hero: {
        eyebrow: `JAN 1–31, ${GENUARY_YEAR} · ON TEZOS`,
        displayWord: "GENUARY",
        displayYear: String(GENUARY_YEAR),
        title: `Genuary ${GENUARY_YEAR} on ${BRAND.name}`,
        subtitle: `on ${BRAND.name}`,
        startLabel: "Jan 1, 2027 · 00:00 UTC",
        summary:
            "A daily generative art theme in January. Make something, publish on chain, win from 3,400 XTZ in prizes.",
        primaryCtaBefore: "How to enter",
        primaryCtaLive: "Enter today's theme",
        secondaryCta: "Follow along",
        newSeedLabel: "New seed",
    },

    countdown: {
        startsInLabel: "Starts in",
        livePrefix: "Live now",
        endedLabel: `Completed · Jan ${GENUARY_YEAR}`,
    },

    whoItsFor: {
        heading: "Who it's for",
        items: [
            { text: "Open to everyone. Publish and you're in." },
            { text: "Enter one day or all 31." },
            {
                text: "Any tools you like, including AI-assisted code. Tell us how you made it if you want to.",
            },
            {
                text: "New to code?",
                link: { label: "Start with The Bridge.", href: "/bridge" },
            },
        ] as const,
    },

    prizes: {
        // In XTZ. The total is the creator prizes plus the Collector's Cup.
        totalPool: "3,400",
        creatorPool: "3,000",
        cupPool: "400",
        // Set when the public payout wallet address is finalized.
        payoutWallet: "",
        weeks: [
            { week: 1, label: "Week 1", range: "Jan 1–7", startDay: 1, endDay: 7 },
            { week: 2, label: "Week 2", range: "Jan 8–14", startDay: 8, endDay: 14 },
            { week: 3, label: "Week 3", range: "Jan 15–21", startDay: 15, endDay: 21 },
            { week: 4, label: "Week 4", range: "Jan 22–31", startDay: 22, endDay: 31 },
        ] as readonly GenuaryWeek[],
        // Biggest first, as they read on the page.
        tiers: [
            {
                id: "grand",
                amount: GENUARY_GRAND_PRIZE_TEZ.toLocaleString("en-US"),
                label: "Grand prize",
                summary: "The best piece of the whole month.",
            },
            {
                id: "weekly",
                amount: `${GENUARY_WEEKLY_PRIZE_TEZ}`,
                label: "Every week",
                summary: "The jury picks a favorite, four weeks running.",
            },
            {
                id: "daily",
                amount: `${GENUARY_DAILY_PRIZE_TEZ}`,
                label: "Every day",
                summary: `One entry wins at random, all ${GENUARY_DAYS} days.`,
            },
        ] as readonly GenuaryPrizeTier[],
    },

    howToEnter: {
        heading: "How to enter",
        steps: [
            {
                number: "1",
                title: `Make a generator in ${BRAND.name} Studio, or take The Bridge.`,
                body: "",
            },
            {
                number: "2",
                title: `Add the tag ${GENUARY_TAG} or genuary2027. A day tag like day-01 is optional, for browsing.`,
                body: "",
            },
            {
                number: "3",
                title: "Publish. You're in.",
                body: "",
            },
        ] as readonly GenuaryStep[],
        exampleLabel: "Your tags",
        exampleTags: [GENUARY_TAG, "day-01"] as const,
        tipLabel: "Tip",
        tip: "use the day you publish, in UTC. If the day tag doesn't match, your piece still counts for the day it was published.",
        freeEntry: GENUARY_FREE_ENTRY_COPY,
    },

    grid: {
        heading: "The month",
        leadPrefix: "All 31 themes drop together.",
        leadLinkLabel: "Follow us",
        leadSuffix: "to catch them when they land.",
        leadPublished: "All 31 themes are out, so you can plan ahead. Make each one on its day.",
    },

    globe: {
        showUntilIso: "2027-02-09T00:00:00Z",
        heading: "Meet us in the Globe",
        bodyPrefix: "The Globe is a 3D event center you walk into from your browser, built by",
        yoeshiLabs: {
            label: "Yoeshi Labs",
            href: "https://yoeshi.art",
        },
        bodySuffix: ". We're there all Genuary, streaming and showing the work.",
        places: [
            {
                name: "The main stage",
                description: "Talks and shows under the dome.",
            },
            {
                name: "The art wall",
                description:
                    "Art made with code, all around the atrium. Press and drag to turn it.",
            },
            {
                name: "Aleatory Alley",
                description: "Our own corner of the Globe, lit up by generative pieces.",
            },
        ] as readonly { readonly name: string; readonly description: string }[],
        cta: {
            label: "Walk into the Globe",
            href: "https://yoeshi.art/globe",
        },
        video: {
            src: "/genuary/globe-rehearsal-talk.mp4",
            poster: "/genuary/globe-rehearsal-talk-poster.webp",
            captionsSrc: "/genuary/globe-rehearsal-talk.en.vtt",
            captionsLabel: "English",
            captionsLang: "en",
            width: 1920,
            height: 1080,
            ariaLabel: "Genuary 2027 talk from the Globe's main stage, with captions",
            caption: "Genuary in 2 minutes 20 seconds, from the Globe's main stage.",
        },
        talks: {
            heading: "Artist talks",
            days: ["Jan 11", "Jan 18", "Jan 25", "Feb 8"] as readonly string[],
            linePrefix: "Times TBA. Follow",
            yoeshi: {
                label: "Yoeshi",
                href: "https://x.com/YinYangYoeshi",
            },
            lineMiddle: "or",
            aleatory: {
                label: BRAND.name,
                href: BRAND.x,
            },
            lineSuffix: "on X for details as we announce them.",
        },
        firstTime: {
            heading: "First time in?",
            items: [
                "Use Chrome on a computer, with headphones. The first load can take a minute.",
                "Click the view to look around, and walk with [W] [A] [S] [D]. [Tab] gives you your mouse back.",
                "Your microphone stays off until you press [M].",
                "The Globe is for visitors 18 and older.",
            ] as readonly string[],
        },
    },

    faq: {
        heading: "FAQ",
        items: [
            {
                id: "need",
                question: "What do I need?",
                answer: "A Tezos wallet and a little tez for the publishing fee.",
                link: { label: "New to Tezos", href: "/tezos" },
            },
            {
                id: "cost",
                question: "How much does publishing cost?",
                xtz: `About ${PUBLISH_COST.min} to ${PUBLISH_COST.max}`,
                answer: "in Tezos storage burn for a typical 2 to 10 KB sketch, paid once when you publish. Studio shows the exact amount before you sign. Whatever you make stays on chain, rendering, for as long as Tezos does.",
            },
            {
                id: "every-day",
                question: "Do I have to do every day?",
                answer: "Enter any days you like. Each day you enter counts on its own.",
            },
            {
                id: "late",
                question: "Can I enter a day late?",
                answer: "Each piece counts for the UTC day it's published. Something published on January 3 (UTC) counts for Day 3, whatever its day tag says. Days run 00:00 to 23:59 UTC.",
            },
            {
                id: "collect",
                question: "Can I collect other people's entries?",
                answer: "Yes, when the artist opens minting on their generator. Collectors pay the artist's price plus a small render fee.",
            },
            {
                id: "entry",
                question: "What counts as an entry?",
                answer: `Any generator published on ${BRAND.name} in January (UTC) with the tag ${GENUARY_TAG} or genuary2027. You can also add a day tag, like day-07, so entries are easy to browse. Which day a piece counts for is set by when it's published, as recorded on chain. Collaborations credit every confirmed creator. Entries come from generators outside our published blocklist.`,
                link: {
                    label: "Read the entry spec",
                    href: "/docs/genuary-tags",
                    external: false,
                },
            },
            {
                id: "payouts",
                question: "How are winners paid?",
                answer: "Prizes are sent to the winning wallet from Aleatory's Genuary 2027 payout wallet. Each week's daily draw prizes are paid with that week's jury pick, on the day the pick is announced (January 11, 18 and 25, and February 4). The grand prize is paid on February 8. You will never have to log in, claim a prize, connect a wallet, or share a recovery phrase to get paid. Anyone asking you to claim a prize is trying to scam you.",
            },
        ] as readonly GenuaryFaqItem[],
    },

    openByDesign: {
        heading: "Open by design",
        body: GENUARY_DAILY_DRAW_COPY,
        tagSpecLabel: "Entry spec",
        drawMethodLabel: "Draw method",
    },

    jury: {
        heading: "Meet the jury",
        summary: "They pick the four weekly winners and the grand prize.",
        members: [
            {
                name: "skllzrmy",
                organization: BRAND.name,
                picture: "/genuary/jury-skllzrmy.webp",
                href: "https://x.com/skllzarmy",
                linkLabel: "@skllzarmy",
            },
            {
                name: "RubisCO",
                organization: "TTC, The Tezos Community",
                picture: "/genuary/jury-rubisco.webp",
                href: "https://x.com/AuRo404",
                linkLabel: "@AuRo404",
            },
            {
                name: "UnknownCollector",
                organization: "Art on Tezos",
                picture: "/genuary/jury-unknowncollector.webp",
                href: "https://x.com/UnknownCo123",
                linkLabel: "@UnknownCo123",
            },
        ],
    },

    credits: {
        heading: "Credits",
        followHeading: "Follow",
        items: [
            {
                name: "Genuary",
                role: "Annual generative art month",
                href: "https://genuary.art",
                linkLabel: "genuary.art",
                external: true,
            },
            {
                name: "Art on Tezos",
                role: "Prize funding and support",
                href: "https://x.com/artontezos_",
                linkLabel: "@artontezos_",
                external: true,
            },
            {
                name: "Yoeshi Labs",
                role: "The Globe",
                href: "https://yoeshi.art",
                linkLabel: "yoeshi.art",
                external: true,
            },
            {
                name: BRAND.name,
                role: "Organizer",
                href: "/about",
                linkLabel: BRAND.url.replace(/^https?:\/\//, "").replace(/\/$/, ""),
                external: false,
            },
        ] as readonly GenuaryCredit[],
    },

    banner: {
        label: `Genuary ${GENUARY_YEAR}`,
        text: "A new generative art theme every day in January on Tezos.",
        cta: "Tell me more",
        dismissLabel: `Dismiss Genuary ${GENUARY_YEAR} banner`,
    },
} as const;

const DAY_TAG_RE = /^day-(0[1-9]|[12]\d|3[01])$/;

/** Zero-padded day tag for day 1..31, e.g. `day-01`. */
export function formatDayTag(day: number): string {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`Genuary day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    return `${GENUARY_DAY_PREFIX}${String(day).padStart(2, "0")}`;
}

/**
 * Current day tag for the `/genuary` two-tag helper:
 * `day-01` before day 1 UTC, today's event day during the 31-day window, `day-31` after.
 */
export function currentGenuaryDayTag(
    nowMs: number = Date.now(),
    windowStartIso: string = GENUARY.startsAtIso,
): string {
    const clock = getGenuaryClockState(nowMs, windowStartIso);
    if (clock.phase === "before") return formatDayTag(1);
    if (clock.phase === "after") return formatDayTag(GENUARY_DAYS);
    return formatDayTag(clock.day);
}

/** True when one tag is an event tag, `genuary27` or `genuary2027` (case-insensitive). */
export function isGenuaryEntryTag(tag: string): boolean {
    return (GENUARY_ENTRY_TAGS as readonly string[]).includes(tag.trim().toLowerCase());
}

/** Returns true when normalized TZIP-21 tags include `genuary27` or `genuary2027` (case-insensitive, 10-tag cap). */
export function hasGenuaryTag(rawTags: unknown): boolean {
    return cleanTags(rawTags).some(isGenuaryEntryTag);
}

/**
 * True when the tags mention Genuary (e.g. `genuary`, `genuary2026`) but carry
 * neither event tag. Studio uses it to point the artist at the tags before they
 * publish.
 */
export function hasGenuaryLookalikeTag(rawTags: unknown): boolean {
    const tags = cleanTags(rawTags);
    return tags.some((t) => t.toLowerCase().includes("genuary")) && !tags.some(isGenuaryEntryTag);
}

function resolveWindowStartMs(windowStartIso: string = GENUARY.startsAtIso): number {
    const raw = windowStartIso.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    if (m) {
        const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0);
        if (Number.isFinite(ms)) return ms;
    }
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return START_MS;
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
}

/**
 * Returns the Genuary day (1..31) for a generator's code seal timestamp in UTC.
 * Window: `[windowStart, windowStart + 31 days)`. Returns null outside it.
 */
export function genuaryEntryDay(
    sealedAtIso: string | null | undefined,
    windowStartIso: string = GENUARY.startsAtIso,
): number | null {
    if (!sealedAtIso) return null;
    const ms = Date.parse(sealedAtIso);
    if (!Number.isFinite(ms)) return null;
    const startMs = resolveWindowStartMs(windowStartIso);
    const endMs = startMs + GENUARY_DAYS * MS_PER_DAY;
    if (ms < startMs || ms >= endMs) return null;
    return Math.floor((ms - startMs) / MS_PER_DAY) + 1;
}

export type GenuaryEntryResult =
    | { readonly eligible: true; readonly day: number; readonly browseDay: number | null }
    | {
          readonly eligible: false;
          readonly reason: "Blocklisted" | "Outside window" | "Missing tag at cutoff";
          readonly day: number | null;
      };

/**
 * Evaluates a generator for Genuary 2027 eligibility from chain state:
 * blocklist check, UTC seal day inside the 31-day window, and `genuary27` or `genuary2027` present at cutoff.
 */
export function evaluateGenuaryEntry(input: {
    address: string;
    sealedAtIso: string | null | undefined;
    tagsAtCutoff: unknown;
    blocked?: ReadonlySet<string>;
    windowStartIso?: string;
}): GenuaryEntryResult {
    const day = genuaryEntryDay(input.sealedAtIso, input.windowStartIso);
    if (day === null) {
        return { eligible: false, reason: "Outside window", day: null };
    }
    const blocked = input.blocked
        ? input.blocked.has(input.address)
        : isBlockedGenerator(input.address);
    if (blocked) {
        return { eligible: false, reason: "Blocklisted", day };
    }
    if (!hasGenuaryTag(input.tagsAtCutoff)) {
        return { eligible: false, reason: "Missing tag at cutoff", day };
    }
    return { eligible: true, day, browseDay: parseGenuaryDay(input.tagsAtCutoff) };
}

/**
 * Returns the clamped Genuary day (1..31) for Studio tag pre-fill:
 * before Day 1 UTC -> 1, after Day 31 UTC -> 31, during the 31-day window -> event day.
 */
export function genuaryPrefillDay(
    now: Date = new Date(),
    windowStartIso: string = GENUARY.startsAtIso,
): number {
    const ms = now.getTime();
    const startMs = resolveWindowStartMs(windowStartIso);
    const endMs = startMs + GENUARY_DAYS * MS_PER_DAY;
    if (ms < startMs) return 1;
    if (ms >= endMs) return GENUARY_DAYS;
    return Math.min(GENUARY_DAYS, Math.max(1, Math.floor((ms - startMs) / MS_PER_DAY) + 1));
}

/**
 * Applies the Studio "This is a Genuary 2027 entry" checkbox to a tag list.
 * Adds `genuary27` and the clamped UTC day tag (`day-01` before Day 1, `day-31`
 * after Day 31) when 2+ slots are free, `genuary27` alone when 1 slot is free,
 * and reports an error when all 10 slots are taken. A draft that already carries
 * `genuary2027` counts as entered. Unchecking removes both event tags and
 * `addedDayTag` when supplied.
 */
export function applyGenuaryPrefill(
    existingTags: readonly string[],
    checked: boolean,
    now: Date = new Date(),
    maxTags = 10,
    addedDayTag: string | null = null,
    windowStartIso: string = GENUARY.startsAtIso,
): { readonly tags: string[]; readonly addedDayTag: string | null; readonly error: string | null } {
    const current = [...existingTags];
    if (!checked) {
        const dropDay = addedDayTag?.trim().toLowerCase() ?? null;
        return {
            tags: current.filter((t) => {
                const l = t.trim().toLowerCase();
                return !isGenuaryEntryTag(l) && (dropDay === null || l !== dropDay);
            }),
            addedDayTag: null,
            error: null,
        };
    }

    const lower = new Set(current.map((t) => t.trim().toLowerCase()));
    const dayTag = formatDayTag(genuaryPrefillDay(now, windowStartIso));

    if (GENUARY_ENTRY_TAGS.some((t) => lower.has(t))) {
        if (!lower.has(dayTag) && current.length < maxTags) {
            return { tags: [...current, dayTag], addedDayTag: dayTag, error: null };
        }
        return { tags: current, addedDayTag: null, error: null };
    }

    const freeSlots = maxTags - current.length;
    if (freeSlots <= 0) {
        return {
            tags: current,
            addedDayTag: null,
            error: "Genuary needs 1 tag slot. Remove a tag to add genuary27.",
        };
    }

    if (freeSlots === 1 || lower.has(dayTag)) {
        return { tags: [...current, GENUARY_TAG], addedDayTag: null, error: null };
    }

    return { tags: [...current, GENUARY_TAG, dayTag], addedDayTag: dayTag, error: null };
}

/**
 * Extracts an optional Genuary day tag (`day-01`..`day-31`) from TZIP-21 tags for UI browsing.
 * Does not determine which day a generator counts for; use `genuaryEntryDay` for entry day.
 */
export function parseGenuaryDay(rawTags: unknown): number | null {
    const tags = cleanTags(rawTags).map((t) => t.toLowerCase());
    if (!tags.some(isGenuaryEntryTag)) return null;

    let lowest: number | null = null;
    for (const tag of tags) {
        const match = DAY_TAG_RE.exec(tag);
        if (!match) continue;
        const day = Number.parseInt(match[1], 10);
        if (lowest === null || day < lowest) {
            lowest = day;
        }
    }
    return lowest;
}

/** Default UTC draw cutoff for day N: `windowStart + N days` at 00:00:00Z. */
export function dayCutoffIso(day: number, windowStartIso: string = GENUARY.startsAtIso): string {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`Genuary day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    const startMs = resolveWindowStartMs(windowStartIso);
    return new Date(startMs + day * MS_PER_DAY).toISOString();
}

export type GenuaryClockState =
    | {
          readonly phase: "before";
          readonly days: number;
          readonly hours: number;
          readonly minutes: number;
          readonly seconds: number;
      }
    | { readonly phase: "live"; readonly day: number }
    | { readonly phase: "after" };

const START_MS = Date.parse(GENUARY.startsAtIso);
const END_MS = Date.parse(GENUARY.endsAtIso);
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/** Computes countdown state relative to the 31-day Genuary window (UTC). */
export function getGenuaryClockState(
    nowMs: number,
    windowStartIso: string = GENUARY.startsAtIso,
): GenuaryClockState {
    const startMs = resolveWindowStartMs(windowStartIso);
    const endMs = startMs + GENUARY_DAYS * MS_PER_DAY;
    if (nowMs < startMs) {
        const diff = startMs - nowMs;
        const days = Math.floor(diff / MS_PER_DAY);
        const hours = Math.floor((diff % MS_PER_DAY) / MS_PER_HOUR);
        const minutes = Math.floor((diff % MS_PER_HOUR) / MS_PER_MINUTE);
        const seconds = Math.floor((diff % MS_PER_MINUTE) / 1000);
        return { phase: "before", days, hours, minutes, seconds };
    }
    if (nowMs < endMs) {
        const day = Math.min(GENUARY_DAYS, Math.floor((nowMs - startMs) / MS_PER_DAY) + 1);
        return { phase: "live", day };
    }
    return { phase: "after" };
}

/** Month names for the plain UTC dates the event pages and rules print. */
export const UTC_MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
] as const;

/** Weekday names for the UTC dates of event days. */
export const UTC_WEEKDAYS = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
] as const;

/**
 * The UTC calendar date of an event day, from the event window (January 1 for
 * the event, the mapped date in a rehearsal), so labels follow the window.
 */
export function genuaryDayDate(
    day: number,
    windowStartIso: string = GENUARY.startsAtIso,
): {
    readonly weekday: string;
    readonly month: string;
    readonly monthShort: string;
    readonly date: number;
} {
    const d = new Date(Date.parse(windowStartIso) + (day - 1) * 86_400_000);
    const month = UTC_MONTHS[d.getUTCMonth()];
    return {
        weekday: UTC_WEEKDAYS[d.getUTCDay()],
        month,
        monthShort: month.slice(0, 3),
        date: d.getUTCDate(),
    };
}

/**
 * What Studio says about entering, by the event's own clock: beside the checkbox,
 * and in the check before a publish. A day is named only while the event runs.
 */
export function genuaryPublishNotes(
    nowMs: number,
    windowStartIso: string = GENUARY.startsAtIso,
): { readonly checkbox: string; readonly publishCheck: string } {
    const clock = getGenuaryClockState(nowMs, windowStartIso);
    if (clock.phase === "after") {
        const ended = `Genuary ${GENUARY.year} has ended. New pieces are welcome any day.`;
        return { checkbox: ended, publishCheck: ended };
    }
    if (clock.phase === "before") {
        const opens = genuaryDayDate(1, windowStartIso);
        const date = `${opens.month} ${opens.date}`;
        return {
            checkbox: `Genuary starts ${date} at 00:00 UTC. Publish from then on to enter.`,
            publishCheck: `Genuary entry: publish on or after ${date}, 00:00 UTC to enter. Pieces published earlier are outside the event.`,
        };
    }
    const time = new Date(nowMs).toISOString().slice(11, 16);
    return {
        checkbox: `Your piece counts for the UTC day you publish it. It's Day ${clock.day} in UTC right now (${time} UTC).`,
        publishCheck: `Genuary entry: this piece counts for Day ${clock.day}, the UTC day you publish it.`,
    };
}

/** True while the Globe section should appear on `/genuary` (through the last talk). */
export function isGlobeSectionVisible(nowMs: number = Date.now()): boolean {
    return nowMs < Date.parse(GENUARY.globe.showUntilIso);
}

/** Shifts award voting and announcement windows when running a rehearsal window. */
export function getGenuaryAwardsForWindow(
    windowStartIso: string = GENUARY.startsAtIso,
): readonly GenuaryAwardSchedule[] {
    const startMs = resolveWindowStartMs(windowStartIso);
    const deltaMs = startMs - START_MS;
    if (deltaMs === 0) return GENUARY_AWARDS;
    return GENUARY_AWARDS.map((a) => {
        const vs = new Date(Date.parse(a.votingStartIso) + deltaMs);
        const ve = new Date(Date.parse(a.votingEndIso) + deltaMs);
        const announceLabel = `${UTC_MONTHS[ve.getUTCMonth()]} ${ve.getUTCDate()}`;
        return {
            ...a,
            votingStartIso: vs.toISOString(),
            votingEndIso: ve.toISOString(),
            announceDateLabel: announceLabel,
        };
    });
}
