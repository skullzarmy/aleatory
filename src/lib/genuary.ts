/**
 * Genuary 2027 event configuration, funnel copy, countdown, and tag matching helpers.
 */
import { cleanTags } from "@provider/metadata";
import { BRAND } from "./config";
import { COST_PER_BYTE, ORIGINATION_OVERHEAD_BYTES } from "./plan";
import { formatTez } from "./utils";

export const GENUARY_YEAR = 2027;
export const GENUARY_DAYS = 31;
export const GENUARY_TAG = "genuary27";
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

export interface GenuaryPrizeTier {
    readonly id: "daily" | "weekly" | "grand";
    readonly label: string;
    readonly summary: string;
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
    /** Daily prompts keyed by day number (1..31), populated as prompts are announced. */
    prompts: {} as Readonly<Record<number, string>>,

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
        description: `A daily generative art prompt in January on ${BRAND.name}. Make something, publish on chain, win from a 3,000 tez prize pool.`,
        ogAlt: `Genuary ${GENUARY_YEAR} on ${BRAND.name}, Jan 1–31`,
        ogTagline: `on ${BRAND.name} · Jan 1–31 · Daily prompts on Tezos`,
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
            "A daily generative art prompt in January. Make something, publish on chain, win from a 3,000 tez prize pool.",
        primaryCtaBefore: "How to enter",
        primaryCtaLive: "Enter today's prompt",
        secondaryCta: "Follow for daily prompts",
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
            { text: "Anyone. No sign-up, no application, no approval." },
            { text: "Enter one day or all 31." },
            {
                text: "Any tools you like, including AI-assisted code. Tell us how you made it if you want to.",
            },
            {
                text: "New to code?",
                link: { label: "Start from a template.", href: "/templates" },
            },
        ] as const,
    },

    prizes: {
        heading: "Prizes",
        totalPool: "3,000 tez",
        showTotal: true as boolean,
        // Keep false until per-tier prize amounts are confirmed for public announcement.
        showAmounts: false as boolean,
        // Set when the public payout wallet address is finalized.
        payoutWallet: "",
        summary: "Every day, every week, and a grand prize, funded by",
        closer: "And whatever you make stays on chain, rendering, for as long as Tezos does.",
        weeks: [
            { week: 1, label: "Week 1", range: "Jan 1–7", startDay: 1, endDay: 7 },
            { week: 2, label: "Week 2", range: "Jan 8–14", startDay: 8, endDay: 14 },
            { week: 3, label: "Week 3", range: "Jan 15–21", startDay: 15, endDay: 21 },
            { week: 4, label: "Week 4", range: "Jan 22–31", startDay: 22, endDay: 31 },
        ] as readonly GenuaryWeek[],
        tiers: [
            {
                id: "daily",
                label: "Daily draw",
                summary: "One entrant each day wins at random. Every entry has a chance.",
                amount: "30 tez / day",
            },
            {
                id: "weekly",
                label: "Weekly picks",
                summary: "The jury's favorite each week (Jan 1–7, 8–14, 15–21, 22–31).",
                amount: "250 tez / week",
            },
            {
                id: "grand",
                label: "Grand prize",
                summary: "One award for the best work of the month.",
                amount: "1,050 tez",
            },
        ] as readonly GenuaryPrizeTier[],
    },

    howToEnter: {
        heading: "How to enter",
        steps: [
            {
                number: "1",
                title: `Make a generator in ${BRAND.name} Studio, or start from a template.`,
                body: "",
            },
            {
                number: "2",
                title: `Add two tags: ${GENUARY_TAG} and the day, like day-01.`,
                body: "",
            },
            {
                number: "3",
                title: "Publish. You're in. No form, no submission.",
                body: "",
            },
        ] as readonly GenuaryStep[],
        exampleLabel: "Click a tag to copy",
        exampleTags: [GENUARY_TAG, "day-01"] as const,
        tipLabel: "Tip",
        tip: "add both tags before you publish.",
    },

    grid: {
        heading: "The month",
        leadPrefix: "Prompts drop at 00:00 UTC each day.",
        leadLinkLabel: "Follow us",
        leadSuffix: "so you don't miss one.",
        tileHoverPrefix: "Prompt drops Jan",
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
                answer: `About ${PUBLISH_COST.min} to ${PUBLISH_COST.max} tez in Tezos storage burn for a typical 2 to 10 KB sketch, paid once when you publish. Studio shows the exact amount before you sign.`,
            },
            {
                id: "every-day",
                question: "Do I have to do every day?",
                answer: "No.",
            },
            {
                id: "late",
                question: "Can I enter a day late?",
                answer: "Daily draws count generators sealed and tagged before that day's cutoff (Jan N+1 00:00 UTC), so a day-01 generator sealed after Day 1's cutoff misses Day 1's draw and shows as a late entry. Full rules for weekly picks and the grand prize will be posted with the announcement on Dec 28.",
            },
            {
                id: "collect",
                question: "Can I collect other people's entries?",
                answer: "Yes, when the artist opens minting on their generator. Collectors pay the artist's price plus a small render fee.",
            },
            {
                id: "entry",
                question: "What counts as an entry?",
                answer: `One generator with both ${GENUARY_TAG} and a day tag (day-01 through day-31), sealed on or after Jan 1 00:00 UTC. We count entries from the blockchain at the end of each day (00:00 UTC), so a generator counts for the first day it qualifies, once. Matching is case-insensitive and trimmed, a generator with several day tags counts for its lowest day, and collaborations credit every confirmed creator.`,
                link: {
                    label: "Read the tag spec",
                    href: "/docs/genuary-tags",
                    external: false,
                },
            },
            {
                id: "payouts",
                question: "How are winners paid?",
                answer: "Prizes are sent directly to the creator wallet that published the winning generator, from one published payout wallet, within 7 days. You will never have to log in, claim a prize, connect a wallet, or share a recovery phrase to get paid. Anyone asking you to claim a prize is trying to scam you.",
            },
        ] as readonly GenuaryFaqItem[],
    },

    openByDesign: {
        heading: "Open by design",
        body: "Entries and the daily draw come straight from the blockchain. The rules and the draw script are public, so anyone can check every result.",
        tagSpecLabel: "Tag spec",
        drawMethodLabel: "Draw method",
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
        text: "A new generative art prompt every day in January on Tezos.",
        cta: "Tell me more",
        dismissLabel: `Dismiss Genuary ${GENUARY_YEAR} banner`,
    },
} as const;

const DAY_TAG_RE = /^day-(0[1-9]|[12]\d|3[01])$/;

/** Returns the public total prize headline when `showTotal` is enabled. */
export function formatTotalPoolLine(
    prizes: { readonly totalPool: string; readonly showTotal: boolean } = GENUARY.prizes,
): string | null {
    return prizes.showTotal ? `${prizes.totalPool} in prizes` : null;
}

/** Zero-padded day tag for day 1..31, e.g. `day-01`. */
export function formatDayTag(day: number): string {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`Genuary day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    return `${GENUARY_DAY_PREFIX}${String(day).padStart(2, "0")}`;
}

/**
 * Extracts the Genuary day (1..31) from a generator's raw TZIP-21 tags.
 * Applies `cleanTags` first so trimming and limits match metadata publishing.
 * Returns the lowest matching day when several day tags are present.
 */
export function parseGenuaryDay(rawTags: unknown): number | null {
    const tags = cleanTags(rawTags).map((t) => t.toLowerCase());
    if (!tags.includes(GENUARY_TAG)) return null;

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

/** Default UTC draw cutoff for day N: Jan (N + 1) 00:00:00Z (Feb 1 for day 31). */
export function dayCutoffIso(day: number): string {
    if (!Number.isInteger(day) || day < 1 || day > GENUARY_DAYS) {
        throw new RangeError(`Genuary day must be an integer between 1 and ${GENUARY_DAYS}`);
    }
    return new Date(Date.UTC(GENUARY_YEAR, 0, day + 1, 0, 0, 0)).toISOString();
}

export type GenuaryClockState =
    | {
          readonly phase: "before";
          readonly days: number;
          readonly hours: number;
          readonly minutes: number;
      }
    | { readonly phase: "live"; readonly day: number }
    | { readonly phase: "after" };

const START_MS = Date.parse(GENUARY.startsAtIso);
const END_MS = Date.parse(GENUARY.endsAtIso);
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/** Computes countdown state relative to Jan 1..31, 2027 UTC. */
export function getGenuaryClockState(nowMs: number): GenuaryClockState {
    if (nowMs < START_MS) {
        const diff = START_MS - nowMs;
        const days = Math.floor(diff / MS_PER_DAY);
        const hours = Math.floor((diff % MS_PER_DAY) / MS_PER_HOUR);
        const minutes = Math.floor((diff % MS_PER_HOUR) / MS_PER_MINUTE);
        return { phase: "before", days, hours, minutes };
    }
    if (nowMs < END_MS) {
        const day = Math.min(GENUARY_DAYS, Math.floor((nowMs - START_MS) / MS_PER_DAY) + 1);
        return { phase: "live", day };
    }
    return { phase: "after" };
}
