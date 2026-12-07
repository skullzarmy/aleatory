/**
 * Genuary 2027 event configuration, copy, and tag matching helpers.
 */
import { cleanTags } from "@provider/metadata";
import { BRAND } from "./config";

export const GENUARY_YEAR = 2027;
export const GENUARY_DAYS = 31;
export const GENUARY_TAG = "genuary27";
export const GENUARY_DAY_PREFIX = "day-";
export const GENUARY_ROUTE = "/genuary";
export const GENUARY_BANNER_DISMISS_KEY = "aleatory:genuary-2027-banner-dismissed";

export interface GenuaryPrizeTier {
    readonly id: "daily" | "weekly" | "finale";
    readonly label: string;
    readonly summary: string;
    readonly amount: string;
}

export interface GenuaryCredit {
    readonly name: string;
    readonly role: string;
    readonly href: string;
    readonly linkLabel: string;
}

export const GENUARY = {
    year: GENUARY_YEAR,
    days: GENUARY_DAYS,
    route: GENUARY_ROUTE,
    tag: GENUARY_TAG,
    dayTagPrefix: GENUARY_DAY_PREFIX,
    startsAtIso: "2027-01-01T00:00:00Z",
    endsAtIso: "2027-02-01T00:00:00Z",
    dateRange: "Jan 1 to 31",
    startLabel: "Jan 1, 2027 · 00:00 UTC",
    bannerDismissKey: GENUARY_BANNER_DISMISS_KEY,

    meta: {
        title: `Genuary ${GENUARY_YEAR}`,
        description: `Genuary ${GENUARY_YEAR} on ${BRAND.name}: 31 daily generative art prompts on Tezos, Jan 1 to 31. Open to everyone, verified on chain, supported by Art on Tezos.`,
        ogAlt: `Genuary ${GENUARY_YEAR} on ${BRAND.name}, Jan 1 to 31`,
        ogTagline: "Jan 1 to 31 · 31 daily prompts on Tezos",
        ogFooter: "Supported by Art on Tezos",
    },

    hero: {
        title: `Genuary ${GENUARY_YEAR} on ${BRAND.name}`,
        subtitle: "Jan 1 to 31",
        startLabel: "Jan 1, 2027 · 00:00 UTC",
        summary: `Genuary is an annual generative art month: 31 daily prompts, one piece a day across January. ${BRAND.name} is hosting its own open, on-chain edition on Tezos. Publish a generator for any day, enter without asking, and verify every count and draw directly from chain state.`,
    },

    banner: {
        label: `Genuary ${GENUARY_YEAR}`,
        text: "31 daily generative art prompts on Tezos, Jan 1 to 31.",
        cta: "Details & how to enter",
        dismissLabel: `Dismiss Genuary ${GENUARY_YEAR} banner`,
    },

    howToEnter: {
        heading: "How to enter",
        intro: `Publish a generator on ${BRAND.name} with two TZIP-21 tags: the event tag and the zero-padded day tag (${GENUARY_DAY_PREFIX}01 through ${GENUARY_DAY_PREFIX}31).`,
        exampleLabel: "Example tags for Day 1",
        exampleTags: [GENUARY_TAG, "day-01"] as const,
        permanenceWarning:
            "Tags cannot be added after publishing. Confirm both tags in Studio before you sign your deploy.",
        rules: [
            "Tag matching is case-insensitive and trimmed.",
            "If a generator carries several day tags, it counts for the lowest day.",
            "Collaborations credit every confirmed creator wallet.",
            "Any tools are welcome, including LLM-assisted code. Entrants are encouraged to share how a piece was made.",
        ] as const,
    },

    theMonth: {
        heading: "The month",
        body: `31 days, one prompt released each day at 00:00 UTC from Jan 1 through Jan 31, ${GENUARY_YEAR}. Prompts will be revealed as the month opens.`,
        status: "Prompts to be revealed",
    },

    prizes: {
        heading: "Prizes",
        // Keep false until prize amounts are confirmed for public announcement.
        showAmounts: false as boolean,
        // Set when the public payout wallet address is finalized.
        payoutWallet: "",
        summary:
            "Daily random draws, weekly jury picks, and finale awards, funded by Art on Tezos.",
        payoutNote:
            "Payouts are sent manually from one published wallet. This site displays results and never moves funds.",
        tiers: [
            {
                id: "daily",
                label: "Daily random draw",
                summary:
                    "One eligible entrant selected per day from a Tezos block hash, capped at two draw wins per wallet.",
                amount: "31 × 30 tez",
            },
            {
                id: "weekly",
                label: "Weekly jury picks",
                summary: "Five weekly selections chosen by the volunteer jury.",
                amount: "5 × 200 tez",
            },
            {
                id: "finale",
                label: "Finale awards",
                summary: "Three end-of-month awards selected by the jury.",
                amount: "500 / 300 / 200 tez",
            },
        ] as readonly GenuaryPrizeTier[],
    },

    openByDesign: {
        heading: "Open by design",
        body: "The tag format and block-hash draw method will be published openly so anyone can reproduce entry counts and verify every result from chain data.",
    },

    credits: {
        heading: "Credits",
        items: [
            {
                name: "Genuary",
                role: "The annual generative art month.",
                href: "https://genuary.art",
                linkLabel: "genuary.art",
            },
            {
                name: "Art on Tezos",
                role: "Prize funding, amplification, and design support.",
                href: "https://x.com/artontezos_",
                linkLabel: "@artontezos_",
            },
        ] as readonly GenuaryCredit[],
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
