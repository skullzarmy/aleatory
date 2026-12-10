/**
 * Verbatim copy, structure, glossary definitions, and accessibility strings
 * for The Bridge (/bridge) guided course.
 */
import { BRAND } from "./config";

export const BRIDGE_TOTAL_SPANS = 8;

export interface BridgeQuizOption {
    readonly id: string;
    readonly label: string;
    readonly correct: boolean;
    readonly feedback: string;
}

export interface BridgeQuiz {
    readonly question: string;
    readonly options: readonly BridgeQuizOption[];
}

export interface BridgeStepItem {
    readonly id: string;
    readonly text: string;
    readonly highlightVars: readonly string[];
    /** Step 3 of Span 8 is descriptive guidance in Studio and does not gate progression. */
    readonly informational?: boolean;
}

export interface BridgeSpanContent {
    readonly number: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
    readonly slug: string;
    readonly title: string;
    readonly time: string;
    readonly youllBeAbleTo: string;
    readonly whereYoureHeadedAlt: string;
    readonly referenceImage: string;
    readonly intro: string;
    readonly mode: "steps" | "goal";
    readonly steps?: readonly BridgeStepItem[];
    readonly goal?: {
        readonly id: string;
        readonly text: string;
        readonly highlightVars: readonly string[];
        readonly hints: readonly string[];
    };
    readonly quiz: BridgeQuiz | null;
    readonly whatYouLearned: string;
    /** Glossary term IDs that may be linked as inline popovers on first mention in this span. */
    readonly glossaryTerms: readonly GlossaryTermId[];
}

export type GlossaryTermId =
    | "generator"
    | "seed"
    | "piece"
    | "edition"
    | "hex-code"
    | "alea"
    | "trait"
    | "tez"
    | "wallet"
    | "publish-cost";

export interface GlossaryEntry {
    readonly id: GlossaryTermId;
    readonly term: string;
    readonly matchPatterns: readonly string[];
    readonly definition: string;
}

export const BRIDGE_GLOSSARY: readonly GlossaryEntry[] = [
    {
        id: "generator",
        term: "Generator",
        matchPatterns: ["generator", "generators"],
        definition: "your piece's code. It makes a new artwork from each seed.",
    },
    {
        id: "seed",
        term: "Seed",
        matchPatterns: ["seed", "seeds"],
        definition:
            "a unique code given to each mint. The same seed always draws the same picture.",
    },
    {
        id: "piece",
        term: "Piece",
        matchPatterns: ["piece", "pieces"],
        definition: "one artwork your generator made from one seed. What a collector owns.",
    },
    {
        id: "edition",
        term: "Edition",
        matchPatterns: ["editions", "edition"],
        definition: "how many pieces can be minted from your generator.",
    },
    {
        id: "hex-code",
        term: "Hex code",
        matchPatterns: ["hex code", "hex codes"],
        definition:
            "a color written as # and six characters, like #e4572e. Your design app shows the same codes.",
    },
    {
        id: "alea",
        term: "alea",
        matchPatterns: ["alea"],
        definition: "the tools Aleatory gives your code, like alea.pick and alea.ready.",
    },
    {
        id: "trait",
        term: "Trait",
        matchPatterns: ["traits", "trait"],
        definition: "a label on each piece, like its palette, shown to collectors.",
    },
    {
        id: "tez",
        term: "Tez",
        matchPatterns: ["tez"],
        definition: "the currency of the Tezos blockchain.",
    },
    {
        id: "wallet",
        term: "Wallet",
        matchPatterns: ["wallet", "wallets"],
        definition:
            "an app that holds your tez and signs for you. More like a key than an account.",
    },
    {
        id: "publish-cost",
        term: "Publish cost",
        matchPatterns: ["publish cost", "cost"],
        definition: "what the network charges once to store your code. Shown before you sign.",
    },
] as const;

export const BRIDGE_GLOSSARY_MAP: Record<GlossaryTermId, GlossaryEntry> = Object.fromEntries(
    BRIDGE_GLOSSARY.map((g) => [g.id, g]),
) as Record<GlossaryTermId, GlossaryEntry>;

export const BRIDGE_EDITOR_TIPS = {
    swatch: {
        label: "Swatch",
        body: "Click or tap a swatch to pick a color. The code beside it, like #e4572e, is that color's hex code, the same one your design app shows.",
    },
    number: {
        label: "Number",
        body: "Drag any number left or right to change it, or tap it for + and − buttons. On a keyboard, put the cursor on a number and press Alt with the up or down arrow. Watch the picture and the code change together.",
    },
} as const;

export const BRIDGE_PLAIN_CHECKS = {
    determinism: {
        label: "Determinism",
        passing: "Looks the same every time it's opened",
        failing:
            "Something changes between openings. Every random choice needs to come from alea, never from the time or the screen size.",
    },
    network: {
        label: "Network",
        passing: "Works offline, forever",
        failing:
            "It reaches out to the internet. Everything your piece needs has to be inside the file.",
    },
    capture: {
        label: "Capture",
        passing: "Says when it's finished",
        failing: "It never says it's done. Add alea.ready(); after your drawing code.",
    },
    cost: {
        label: "Cost",
        format: (tez: string) => `About ${tez} tez to publish`,
    },
} as const;

export const BRIDGE_OVERVIEW = {
    title: "The Bridge",
    lead: "From digital artist to generative artist. Eight short steps, about an hour in total, all in your browser, on any device.",
    body: "You already know color, composition and layers. Generative art adds one idea: instead of making one image, you make a set of rules that makes many images, every one of them yours. Each step takes a few minutes and ends with something you made. By the end you'll have published your first piece on Aleatory.",
    whatYoullLearn: [
        "how code draws a picture",
        "how to repeat and vary shapes",
        "how chance and seeds work",
        "how to turn your style into rules",
        "how to publish a piece that lasts",
    ] as const,
    startButton: "Start step 1",
    continueButton: (n: number) => `Continue step ${n}`,
    discordLead: "Stuck?",
    discordLink: "Ask in our Discord",
    discordSuffix: ", real people answer.",
    offlineLead: "Prefer working on your own computer?",
    offlineLink: "Work offline.",
} as const;

export const BRIDGE_SPANS: readonly BridgeSpanContent[] = [
    {
        number: 1,
        slug: "01-the-canvas-you-know",
        title: "The canvas you know",
        time: "5 min",
        youllBeAbleTo: "change a picture by changing its code.",
        whereYoureHeadedAlt: "A large teal circle sitting left of center on a cream background.",
        referenceImage: "/bridge/ref/span-1.png",
        intro: "This is a canvas with a background and one circle, written as code. Each line is a choice you'd make in a design app: a color, a size, a position. Change one and the picture changes.",
        mode: "steps",
        steps: [
            {
                id: "s1-color",
                text: "Pick a new color with the swatch next to color.",
                highlightVars: ["color"],
            },
            {
                id: "s1-size",
                text: "Change size until the circle feels right.",
                highlightVars: ["size"],
            },
            {
                id: "s1-pos",
                text: "Change x and y to move it around the canvas.",
                highlightVars: ["x", "y"],
            },
        ],
        quiz: {
            question: "You want a bigger circle. What do you change?",
            options: [
                {
                    id: "size",
                    label: "size",
                    correct: true,
                    feedback: "Right. Each line controls one thing.",
                },
                {
                    id: "x",
                    label: "x",
                    correct: false,
                    feedback: "That moves it sideways. Size is its own line.",
                },
                {
                    id: "background",
                    label: "background",
                    correct: false,
                    feedback: "That's the color behind it.",
                },
            ],
        },
        whatYouLearned: "In code, a picture is a list of choices you can see and change.",
        glossaryTerms: ["hex-code"],
    },
    {
        number: 2,
        slug: "02-layers-become-loops",
        title: "Layers become loops",
        time: "5 min",
        youllBeAbleTo: "make a pattern by repeating one shape.",
        whereYoureHeadedAlt:
            "A tight grid of small orange-red circles, twelve across and twelve down, on a cream background.",
        referenceImage: "/bridge/ref/span-2.png",
        intro: "In a design app, a pattern means duplicating a layer again and again. Here the pattern is described once and repeats on its own. Every circle in this grid comes from the same few lines.",
        mode: "steps",
        steps: [
            {
                id: "s2-grid",
                text: "Raise columns and rows to 12.",
                highlightVars: ["columns", "rows"],
            },
            {
                id: "s2-spacing",
                text: "Lower spacing until they fit.",
                highlightVars: ["spacing"],
            },
            {
                id: "s2-size",
                text: "Change size to change every circle at once.",
                highlightVars: ["size"],
            },
        ],
        quiz: {
            question: "You changed size once. How many circles changed?",
            options: [
                {
                    id: "all",
                    label: "All of them",
                    correct: true,
                    feedback: "Yes. Describe it once, and it applies everywhere.",
                },
                {
                    id: "first",
                    label: "Just the first",
                    correct: false,
                    feedback: "Every circle reads the same size, so they all changed.",
                },
            ],
        },
        whatYouLearned: "Repetition comes free. One number, a hundred circles.",
        glossaryTerms: [],
    },
    {
        number: 3,
        slug: "03-the-brush-that-paints-differently",
        title: "The brush that paints differently",
        time: "8 min",
        youllBeAbleTo: "use chance to vary size, color and position.",
        whereYoureHeadedAlt:
            "A loose grid of circles in four colors, each a different size and nudged slightly off the grid.",
        referenceImage: "/bridge/ref/span-3.png",
        intro: "Now let chance in. Each circle gets its own size, color and nudge, chosen at random within limits you set, like a scatter brush that never makes the same stroke twice.",
        mode: "steps",
        steps: [
            {
                id: "s3-wobble",
                text: "Raise wobble from 0 and watch the grid loosen.",
                highlightVars: ["wobble"],
            },
            {
                id: "s3-sizes",
                text: "Lower minSize and raise maxSize.",
                highlightVars: ["minSize", "maxSize"],
            },
            {
                id: "s3-colors",
                text: "Use the swatches in colors to make the palette yours.",
                highlightVars: ["colors"],
            },
        ],
        quiz: {
            question: "You set wobble to 0. What happens?",
            options: [
                {
                    id: "grid",
                    label: "The circles sit in a perfect grid",
                    correct: true,
                    feedback: "Right. Zero chance, zero wobble.",
                },
                {
                    id: "disappear",
                    label: "The circles disappear",
                    correct: false,
                    feedback: "They stay. They just stop moving off the grid.",
                },
            ],
        },
        whatYouLearned: "Chance is a material, like color. You decide how much to use.",
        glossaryTerms: ["alea"],
    },
    {
        number: 4,
        slug: "04-the-seed",
        title: "The seed",
        time: "8 min",
        youllBeAbleTo: "explain what a seed is and control how rare something is.",
        whereYoureHeadedAlt:
            "The loose grid of colored circles with three small gold squares scattered among them.",
        referenceImage: "/bridge/ref/span-4.png",
        intro: "Next to your preview are 16 versions of this piece. Each comes from a different seed, a code that steers every random choice. The same seed always draws exactly the same picture, on any computer, forever. When a collector mints your piece, they get their own seed, and their own version.",
        mode: "steps",
        steps: [
            {
                id: "s4-more",
                text: 'Choose "Show more" to see 16 new seeds.',
                highlightVars: [],
            },
            {
                id: "s4-gold-try",
                text: "Raise goldChance to 0.3, then lower it again. Watch how often gold appears.",
                highlightVars: ["goldChance"],
            },
            {
                id: "s4-gold-rare",
                text: "Leave it where rare feels rare.",
                highlightVars: ["goldChance"],
            },
        ],
        quiz: {
            question: "Two collectors mint the same seed. What do they get?",
            options: [
                {
                    id: "same",
                    label: "The exact same picture",
                    correct: true,
                    feedback: "Yes. That's what makes each piece verifiable forever.",
                },
                {
                    id: "different",
                    label: "Two different pictures",
                    correct: false,
                    feedback:
                        "Same seed, same picture, every time. Different seeds give different pictures.",
                },
            ],
        },
        whatYouLearned:
            "Every piece is unique and exactly repeatable. Rare things can be truly rare.",
        glossaryTerms: ["seed", "piece"],
    },
    {
        number: 5,
        slug: "05-your-palette-your-rules",
        title: "Your palette, your rules",
        time: "10 min",
        youllBeAbleTo: "turn your own style into rules.",
        whereYoureHeadedAlt:
            "A scattered composition of about a hundred circles and squares in deep blue and coral.",
        referenceImage: "/bridge/ref/span-5.png",
        intro: "From here on, this is your piece. Start with what makes your work yours: your colors. Then set the limits: how sparse, how full, how big, how wild.",
        mode: "goal",
        goal: {
            id: "s5-goal",
            text: "Make the preview feel like your work.",
            highlightVars: [
                "palettes",
                "minCount",
                "maxCount",
                "minSize",
                "maxSize",
                "wobble",
                "squareChance",
            ],
            hints: [
                "Start with palettes, using colors from your own work.",
                "minCount and maxCount set how busy it gets.",
                "squareChance mixes in squares.",
            ],
        },
        quiz: {
            question: "Where does your style live in a generative piece?",
            options: [
                {
                    id: "rules",
                    label: "In the rules: the colors, ranges and limits",
                    correct: true,
                    feedback: "Exactly. You're designing the rules, not each picture.",
                },
                {
                    id: "one-seed",
                    label: "In one perfect seed",
                    correct: false,
                    feedback:
                        "Each collector gets a different seed, so your style has to live in the rules.",
                },
            ],
        },
        whatYouLearned: "In generative art, style lives in the rules.",
        glossaryTerms: ["piece", "seed"],
    },
    {
        number: 6,
        slug: "06-composing-with-chance",
        title: "Composing with chance",
        time: "10 min",
        youllBeAbleTo: "curate a range so every result is one you'd sign.",
        whereYoureHeadedAlt:
            "Sixteen versions of the scattered composition side by side, each different and all clearly the same artist's work.",
        referenceImage: "/bridge/ref/span-6.png",
        intro: "Look at your piece the way a curator would. Any of these 16 could end up in a collector's hands. If one doesn't feel like yours, your rules allow too much. Tighten them until every version is one you'd sign.",
        mode: "goal",
        goal: {
            id: "s6-goal",
            text: "Every version you see is one you'd sign.",
            highlightVars: ["minCount", "maxCount", "minSize", "maxSize", "wobble", "squareChance"],
            hints: [
                "Find the weakest version and ask what caused it. Too empty? Raise minCount. Too busy? Lower maxCount.",
                "Your piece now names two traits, Palette and Density, that collectors see. They update on their own.",
            ],
        },
        quiz: {
            question: "One version in 16 looks wrong. What do you do?",
            options: [
                {
                    id: "tighten",
                    label: "Tighten the rule that allowed it",
                    correct: true,
                    feedback: "Yes. Fix the range, not the one picture.",
                },
                {
                    id: "ignore",
                    label: "Ignore it, it's rare",
                    correct: false,
                    feedback: "A collector might get exactly that one. Tighten the rule.",
                },
            ],
        },
        whatYouLearned: "You're not designing an image. You're designing a range.",
        glossaryTerms: ["trait", "piece"],
    },
    {
        number: 7,
        slug: "07-the-three-rules",
        title: "The three rules",
        time: "5 min",
        youllBeAbleTo: "explain why on-chain pieces follow three rules, and fix one.",
        whereYoureHeadedAlt:
            "The scattered composition of circles and squares, finished and ready for the chain.",
        referenceImage: "/bridge/ref/span-7.png",
        intro: "Pieces on Aleatory live on the blockchain and have to keep working forever, without us. So every piece follows three rules: it looks the same every time it's opened, it works with no internet, and it says when it has finished drawing. The checks test all three. One needs your attention.",
        mode: "goal",
        goal: {
            id: "s7-goal",
            text: "Get all three checks green.",
            highlightVars: [],
            hints: [
                "The check says your piece never says it's done.",
                'Put the cursor at the very end of your code, start a new line, and type alea.ready(); (or choose "Add it for me").',
            ],
        },
        quiz: {
            question: "Why can't a piece load anything from the internet?",
            options: [
                {
                    id: "break",
                    label: "The link could break, and the piece would stop working",
                    correct: true,
                    feedback: "Right. Everything it needs lives inside it, forever.",
                },
                {
                    id: "slow",
                    label: "It's slower",
                    correct: false,
                    feedback: "Speed isn't the issue. Links break; the chain doesn't.",
                },
            ],
        },
        whatYouLearned: "These rules are why on-chain art outlasts websites, including ours.",
        glossaryTerms: ["alea", "piece"],
    },
    {
        number: 8,
        slug: "08-publish",
        title: "Publish",
        time: "10 min",
        youllBeAbleTo: "publish your piece on Aleatory.",
        whereYoureHeadedAlt: "Your scattered composition, ready to publish.",
        referenceImage: "/bridge/ref/span-8.png",
        intro: "Your piece is ready. Publishing stores its code on the Tezos blockchain, under your name. You'll need a wallet and a little tez to pay the network for storage. If that's new to you, our New to Tezos guide takes about ten minutes, and works on your phone too.",
        mode: "steps",
        steps: [
            {
                id: "s8-tezos",
                text: "Open New to Tezos if you don't have a wallet yet.",
                highlightVars: [],
            },
            {
                id: "s8-studio",
                text: 'Choose "Open in Studio to publish".',
                highlightVars: [],
            },
            {
                id: "s8-details",
                text: "Name your piece, add a short description, set a price and editions. Studio shows the exact cost before you sign.",
                highlightVars: [],
                informational: true,
            },
        ],
        quiz: null,
        whatYouLearned: "You're a generative artist now.",
        glossaryTerms: ["wallet", "tez", "edition", "publish-cost"],
    },
] as const;

export const BRIDGE_DONE = {
    title: "You crossed.",
    body: "You've published a generative piece on Aleatory. It lives on the blockchain, it makes a new artwork for every collector, and every one of them is yours.",
    buttons: {
        view: "View your piece",
        share: "Share it",
        genuary: "Enter Genuary",
        another: "Make another",
    },
    below: "Want to keep going? The full Studio and starter templates are open to you, and our Discord is where artists share what they're making.",
    shareLine: "I just published my first generative piece on Aleatory",
} as const;

export const BRIDGE_LOCAL = {
    title: "Work offline",
    lead: "Prefer your own computer? Everything in the Bridge works there too.",
    compactNotice:
        "These steps are for a computer. Everything else in the Bridge works right here on your phone.",
    zipHref: "/bridge/aleatory-bridge-sketches.zip",
    steps: [
        "Download the starter sketches: one zip, eight files.",
        "Unzip and open any file in your browser. It draws right away. Add ?seed=hello to the end of the address to see a different seed.",
        "To edit, open the file in a free code editor such as VS Code, save, and refresh the browser.",
        "When it's ready, use Import in Studio and publish from there.",
    ] as const,
    closingPrefix: "Want to go further? The full toolkit is in our",
    closingLink: "documentation",
} as const;

export const BRIDGE_CONTEXT = {
    label: "Copy Aleatory context",
    note: "Using an AI assistant? Paste this in first so it knows how Aleatory pieces work.",
    copied: "Copied.",
} as const;

export const BRIDGE_HELP = {
    prompt: "Stuck?",
    linkLabel: "Ask in our Discord",
    href: BRAND.discord,
} as const;

export function getBridgeSpan(step: number): BridgeSpanContent | null {
    if (!Number.isInteger(step) || step < 1 || step > BRIDGE_TOTAL_SPANS) return null;
    return BRIDGE_SPANS[step - 1] ?? null;
}

export function bridgeSpanTitle(span: BridgeSpanContent): string {
    return `Step ${span.number} of ${BRIDGE_TOTAL_SPANS}: ${span.title} · The Bridge`;
}
