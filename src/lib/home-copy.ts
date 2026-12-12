/**
 * Lightweight, zero-dependency copy and formatting primitives for the home page.
 * Kept separate from `src/lib/home.ts` so client components never pull Bridge
 * or Genuary modules into the `/` initial bundle.
 */
import { BRAND } from "./config";

export const HOME_HEADLINE = "Art written in code. Drawn by chance.";
export const HOME_SUBLINE = "Stored on Tezos, rendering forever.";

export const HOME_COPY = {
    meta: {
        title: `${BRAND.name}: ${HOME_HEADLINE}`,
        description:
            "Fully on-chain generative art on Tezos. Collect a one-of-a-kind piece drawn just for you, or make generative art of your own.",
        ogAlt: `Nine generative artworks from ${BRAND.name}, with the words ${HOME_HEADLINE}`,
    },
    skipToDoors: "Skip to Collect and Make",
    hero: {
        headline: HOME_HEADLINE,
        subline: HOME_SUBLINE,
        newSeedLabel: "New seed",
        fallbackTitle: "The Bridge: Wobble Grid",
        fallbackArtist: BRAND.name,
    },
    doors: {
        collect: {
            title: "Collect",
            line: "Own a one-of-a-kind piece, drawn just for you when you mint.",
            primary: { label: "Browse generators", href: "/explore" },
            secondary: { label: "New to Tezos? Start here", href: "/tezos" },
            returningSecondary: { label: "Your pieces", href: "/mine" },
        },
        make: {
            title: "Make",
            line: "Write the rules. Every collector gets a new original.",
            primary: { label: "Open Studio", href: "/studio" },
            secondary: { label: "New to code? Take the Bridge", href: "/bridge" },
            returningFinishedSecondary: { label: "Starter kits", href: "/templates" },
            previewCaption: "Code on the left changes the drawing on the right.",
        },
    },
    plaza: {
        heading: "Live now",
        browseAll: { label: "Browse all generators", href: "/explore" },
    },
    howItWorks: {
        heading: "How Aleatory works",
        steps: [
            { caption: "An artist writes the rules." },
            { caption: "Every mint brings its own seed." },
            { caption: "Together they draw a piece that's yours alone." },
        ] as const,
    },
    trust: [
        {
            id: "on-chain",
            title: "Fully on-chain.",
            body: "Every generator's code lives on Tezos itself.",
        },
        {
            id: "redrawn",
            title: "Redrawn forever.",
            body: "Anyone can redraw any piece from its seed.",
        },
        {
            id: "permanent",
            title: "Nothing to go dark.",
            body: "Pieces render from the chain, with no servers to keep alive.",
        },
        {
            id: "open-source",
            title: "Open source.",
            body: "Aleatory's own code is public domain.",
        },
    ] as const,
} as const;

export interface DoorBranch {
    readonly label: string;
    readonly href: string;
}

export interface ResolvedDoorBranches {
    readonly collectPrimary: DoorBranch;
    readonly collectSecondary: DoorBranch;
    readonly makePrimary: DoorBranch;
    readonly makeSecondary: DoorBranch;
}

export const DEFAULT_DOOR_BRANCHES: ResolvedDoorBranches = {
    collectPrimary: HOME_COPY.doors.collect.primary,
    collectSecondary: HOME_COPY.doors.collect.secondary,
    makePrimary: HOME_COPY.doors.make.primary,
    makeSecondary: HOME_COPY.doors.make.secondary,
};

/** Truncates a seed cleanly for compact UI labels (`oo7a3f…8b2c`). */
export function shortSeed(seed: string): string {
    if (!seed) return "";
    if (seed.length <= 14) return seed;
    return `${seed.slice(0, 8)}…${seed.slice(-4)}`;
}
