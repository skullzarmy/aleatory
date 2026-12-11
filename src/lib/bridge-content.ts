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

export interface BridgeCodeNote {
    readonly code: string;
    readonly explanation: string;
    /** Substring markers matched in the editable region for both jump-to-line and "New" gutter badges. */
    readonly matchLines: readonly string[];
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
    readonly insideTheCode?: {
        readonly lead: string;
        readonly items: readonly BridgeCodeNote[];
    };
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

export const BRIDGE_GLOSSARY_LEAD = "Ten words you'll meet in the Bridge, in plain language.";

export const BRIDGE_GLOSSARY: readonly GlossaryEntry[] = [
    {
        id: "generator",
        term: "Generator",
        matchPatterns: ["generator", "generators"],
        definition: "Your piece's code. It makes a new artwork from each seed.",
    },
    {
        id: "seed",
        term: "Seed",
        matchPatterns: ["seed", "seeds"],
        definition:
            "A unique code given to each mint. The same seed always draws the same picture.",
    },
    {
        id: "piece",
        term: "Piece",
        matchPatterns: ["piece", "pieces"],
        definition: "One artwork your generator made from one seed. What a collector owns.",
    },
    {
        id: "edition",
        term: "Edition",
        matchPatterns: ["editions", "edition"],
        definition: "How many pieces can be minted from your generator.",
    },
    {
        id: "hex-code",
        term: "Hex code",
        matchPatterns: ["hex code", "hex codes"],
        definition:
            "A color written as # and six characters, like #e4572e. Your design app shows the same codes.",
    },
    {
        id: "alea",
        term: "alea",
        matchPatterns: ["alea"],
        definition: "The tools Aleatory gives your code, like alea.pick and alea.ready.",
    },
    {
        id: "trait",
        term: "Trait",
        matchPatterns: ["traits", "trait"],
        definition: "A label on each piece, like its palette, shown to collectors.",
    },
    {
        id: "tez",
        term: "Tez",
        matchPatterns: ["tez"],
        definition: "The currency of the Tezos blockchain.",
    },
    {
        id: "wallet",
        term: "Wallet",
        matchPatterns: ["wallet", "wallets"],
        definition:
            "An app that holds your tez and signs for you. More like a key than an account.",
    },
    {
        id: "publish-cost",
        term: "Publish cost",
        matchPatterns: ["publish cost", "cost"],
        definition: "What the network charges once to store your code. Shown before you sign.",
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
        insideTheCode: {
            lead: "Here's what each line does.",
            items: [
                {
                    code: 'const background = "#f2efe8";',
                    explanation: "The color of the canvas, as a hex code.",
                    matchLines: ["const background ="],
                },
                {
                    code: "const color, const size, const x, const y",
                    explanation:
                        "The circle's color, its width, and where its center sits. The canvas is 1000 wide and 1000 tall, so 500, 500 is the middle.",
                    matchLines: ["const color =", "const size =", "const x =", "const y ="],
                },
                {
                    code: "fillBackground(background);",
                    explanation: "Paints the whole canvas in your background color.",
                    matchLines: ["fillBackground(background);"],
                },
                {
                    code: "circle(x, y, size, color);",
                    explanation: "Draws one circle, using the four choices above.",
                    matchLines: ["circle(x, y, size, color);"],
                },
            ],
        },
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
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "const columns, const rows, const spacing",
                    explanation: "How many circles across, how many down, and how far apart.",
                    matchLines: ["const columns =", "const rows =", "const spacing ="],
                },
                {
                    code: "const startX, const startY",
                    explanation:
                        "Where the first circle goes, worked out so the whole grid sits in the middle.",
                    matchLines: ["const startX =", "const startY ="],
                },
                {
                    code: "for (let row = 0; row < rows; row++)",
                    explanation:
                        "Repeat for every row. The line inside it does the same for every column, so the code in the middle runs once per circle.",
                    matchLines: [
                        "for (let row = 0; row < rows; row++)",
                        "for (let col = 0; col < columns; col++)",
                    ],
                },
                {
                    code: "const gridX, const gridY",
                    explanation:
                        "This circle's spot on the grid: the start, plus one step of spacing for each column or row before it.",
                    matchLines: ["const gridX =", "const gridY ="],
                },
                {
                    code: "circle(gridX, gridY, size, color);",
                    explanation: "Draws the circle at its spot.",
                    matchLines: ["circle(gridX, gridY, size, color);"],
                },
            ],
        },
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
        youllBeAbleTo: "use chance to vary size and position.",
        whereYoureHeadedAlt:
            "A loose grid of orange-red circles, each a different size and nudged slightly off the grid.",
        referenceImage: "/bridge/ref/span-3.png",
        intro: "Until now, every number was one you chose. Now you'll let chance choose some, inside limits you set. Aleatory gives your code a tool for this: alea.randBetween picks a number anywhere between two values. Every circle asks for its own number, so every circle comes out different.",
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "const minSize, const maxSize",
                    explanation: "The smallest and largest a circle can be. They replace size.",
                    matchLines: ["const minSize =", "const maxSize ="],
                },
                {
                    code: "const wobble",
                    explanation:
                        "How far each circle may drift from its spot. At 0, nothing drifts.",
                    matchLines: ["const wobble ="],
                },
                {
                    code: "alea.randBetween(-wobble, wobble)",
                    explanation:
                        "Your first chance tool. It picks a number anywhere between the two values you give it. Here it picks a drift left or right, then up or down.",
                    matchLines: [
                        "const nudgeX = alea.randBetween(-wobble, wobble);",
                        "const nudgeY = alea.randBetween(-wobble, wobble);",
                    ],
                },
                {
                    code: "alea.randBetween(minSize, maxSize)",
                    explanation: "The same tool again, picking a size between your two limits.",
                    matchLines: ["const d = alea.randBetween(minSize, maxSize);"],
                },
                {
                    code: "circle(gridX + nudgeX, gridY + nudgeY, d, color);",
                    explanation: "Draws the circle at its spot plus its drift, at its random size.",
                    matchLines: ["circle(gridX + nudgeX, gridY + nudgeY, d, color);"],
                },
            ],
        },
        mode: "steps",
        steps: [
            {
                id: "s3-wobble",
                text: "Raise wobble from 0 and watch the grid loosen.",
                highlightVars: ["wobble"],
            },
            {
                id: "s3-sizes",
                text: "Pull the sizes apart: lower minSize and raise maxSize.",
                highlightVars: ["minSize", "maxSize"],
            },
            {
                id: "s3-match",
                text: "Set minSize and maxSize to the same number. Every circle matches again. Then pull them apart however you like.",
                highlightVars: ["minSize", "maxSize"],
            },
        ],
        quiz: {
            question: "You set wobble to 0. What happens?",
            options: [
                {
                    id: "grid",
                    label: "The circles sit in a perfect grid",
                    correct: true,
                    feedback: "Right. No room for chance, no drift.",
                },
                {
                    id: "disappear",
                    label: "The circles disappear",
                    correct: false,
                    feedback: "They stay. They just stop drifting off the grid.",
                },
            ],
        },
        whatYouLearned:
            "Chance is a material, like color. You set the limits; chance fills in the rest.",
        glossaryTerms: ["alea"],
    },
    {
        number: 4,
        slug: "04-the-seed",
        title: "The seed",
        time: "8 min",
        youllBeAbleTo: "explain what a seed is and control how rare something is.",
        whereYoureHeadedAlt:
            "The loose grid of orange-red circles with three small gold squares scattered among them.",
        referenceImage: "/bridge/ref/span-4.png",
        intro: "Next to your preview are 16 versions of this piece. Each comes from a different seed, a code that steers every random choice. The same seed always draws exactly the same picture, on any computer, forever. When a collector mints your piece, they get their own seed, and their own version.",
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "const goldChance",
                    explanation:
                        "How often something rare happens, from 0 (never) to 1 (always). 0.05 means about 1 in 20.",
                    matchLines: ["const goldChance ="],
                },
                {
                    code: "if (alea.chance(goldChance))",
                    explanation:
                        "Rolls the dice for each shape. When it comes up yes, the shape is a gold square. Otherwise it's a circle, as before.",
                    matchLines: [
                        "if (alea.chance(goldChance))",
                        'square(gridX + nudgeX, gridY + nudgeY, d, "#d4af37");',
                    ],
                },
            ],
        },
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
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "const palettes",
                    explanation: "Three palettes, each a list of four colors.",
                    matchLines: ["const palettes ="],
                },
                {
                    code: "alea.randInt(0, palettes.length - 1)",
                    explanation:
                        "Like randBetween, but it picks whole numbers only. Here it picks one palette for the whole piece.",
                    matchLines: [
                        "const paletteIndex = alea.randInt(0, palettes.length - 1);",
                        "const palette = palettes[paletteIndex];",
                    ],
                },
                {
                    code: "alea.randInt(minCount, maxCount)",
                    explanation: "Picks how many shapes this piece gets.",
                    matchLines: ["const count = alea.randInt(minCount, maxCount);"],
                },
                {
                    code: "for (let i = 0; i < count; i++)",
                    explanation:
                        "Repeats once per shape. It's the same idea as the grid, with a single count.",
                    matchLines: ["for (let i = 0; i < count; i++)"],
                },
                {
                    code: "alea.randBetween(100, 900)",
                    explanation: "A random spot, kept 100 units clear of each edge.",
                    matchLines: [
                        "const x = alea.randBetween(100, 900);",
                        "const y = alea.randBetween(100, 900);",
                    ],
                },
                {
                    code: "alea.pick(palette)",
                    explanation: "Picks one color from this piece's palette.",
                    matchLines: ["const c = alea.pick(palette);"],
                },
            ],
        },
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
        glossaryTerms: ["generator", "piece", "seed"],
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
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "const density",
                    explanation:
                        "Names how full this piece came out (Sparse, Balanced or Dense), based on where its count landed between your limits.",
                    matchLines: ["const density ="],
                },
                {
                    code: "alea.features({ Palette: paletteIndex + 1, Density: density })",
                    explanation: "Tells Aleatory the traits collectors see for this piece.",
                    matchLines: ["alea.features({ Palette: paletteIndex + 1, Density: density });"],
                },
            ],
        },
        mode: "goal",
        goal: {
            id: "s6-goal",
            text: "Every version you see is one you'd sign.",
            highlightVars: ["minCount", "maxCount", "minSize", "maxSize", "squareChance"],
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
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "alea.ready();",
                    explanation:
                        "Tells Aleatory the drawing is finished, so it can capture the image. It goes after all your drawing code.",
                    matchLines: ["alea.ready();"],
                },
            ],
        },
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
    notPublished: {
        title: "Almost there.",
        body: "Publish your piece from Studio and you'll land back here.",
        button: "Open your piece in Studio",
    },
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

export function firstStepForGlossaryTerm(termId: GlossaryTermId): number {
    const match = BRIDGE_SPANS.find((span) => span.glossaryTerms.includes(termId));
    return match?.number ?? 1;
}
