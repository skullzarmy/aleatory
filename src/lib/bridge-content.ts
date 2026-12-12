/**
 * Verbatim copy, structure, glossary definitions, and accessibility strings
 * for The Bridge (/bridge) guided course.
 */
import { BRAND } from "./config";

export const BRIDGE_TOTAL_SPANS = 8;

export type BridgeTemplateId = "vanilla" | "p5" | "svg";

export interface BridgeTemplateOption {
    readonly id: BridgeTemplateId;
    readonly kindId: number;
    readonly name: string;
    readonly description: string;
    readonly zipHref: string;
}

export const BRIDGE_TEMPLATES: readonly BridgeTemplateOption[] = [
    {
        id: "vanilla",
        kindId: 1,
        name: "Vanilla canvas",
        description:
            "Draw to a canvas yourself, like everything you did in this course. Start here if you're not sure.",
        zipHref: "/templates/vanilla.zip",
    },
    {
        id: "p5",
        kindId: 3,
        name: "p5.js",
        description:
            "The popular creative coding library. Start here if you've used p5 or Processing.",
        zipHref: "/templates/p5.zip",
    },
    {
        id: "svg",
        kindId: 2,
        name: "SVG",
        description:
            "Vector shapes that stay sharp at any size. Start here if you work in Illustrator, Figma or Inkscape.",
        zipHref: "/templates/svg.zip",
    },
] as const;

export function getBridgeTemplate(id?: string): BridgeTemplateOption {
    return BRIDGE_TEMPLATES.find((t) => t.id === id) ?? BRIDGE_TEMPLATES[0];
}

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
    readonly informational?: boolean;
}

export interface BridgeCodeNote {
    readonly id?: string;
    readonly code: string;
    readonly explanation: string;
    /** Substring markers matched in the editor for both jump-to-line and gutter badges. */
    readonly matchLines: readonly string[];
    /** Optional short label for Step 6's whole-file anatomy gutter badges. */
    readonly gutterLabel?: string;
}

export interface BridgeSpanContent {
    readonly number: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
    readonly slug: string;
    readonly title: string;
    readonly time: string;
    readonly youllBeAbleTo: string;
    readonly whereYoureHeadedAlt?: string;
    readonly referenceImage?: string;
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
    /** Glossary term IDs linked as inline popovers on first mention in this span. */
    readonly glossaryTerms: readonly GlossaryTermId[];
}

export type GlossaryTermId =
    | "generator"
    | "seed"
    | "piece"
    | "hex-code"
    | "alea"
    | "trait"
    | "param"
    | "template"
    | "starter-kit"
    | "terminal";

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
            "A unique code that steers every random choice. On a minted piece, it's the fingerprint of that mint's transaction on Tezos, so no two mints share one. The same seed always draws the same picture.",
    },
    {
        id: "piece",
        term: "Piece",
        matchPatterns: ["piece", "pieces"],
        definition: "One artwork your generator made from one seed.",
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
        definition:
            "The object Aleatory gives your code, holding the seed and every chance tool, like alea.pick and alea.ready.",
    },
    {
        id: "trait",
        term: "Trait",
        matchPatterns: ["traits", "trait"],
        definition: "A label on each piece, like its palette, that people can see and sort by.",
    },
    {
        id: "param",
        term: "Param",
        matchPatterns: ["params", "param"],
        definition:
            "A setting a collector chooses when they mint, which your code reads with alea.param.",
    },
    {
        id: "template",
        term: "Template",
        matchPatterns: ["templates", "template"],
        definition: "A starting file for one way of working, like canvas, p5.js or SVG.",
    },
    {
        id: "starter-kit",
        term: "Starter kit",
        matchPatterns: ["starter kits", "starter kit"],
        definition: "A template packed for your computer, with a readme and a small local server.",
    },
    {
        id: "terminal",
        term: "Terminal",
        matchPatterns: ["terminal"],
        definition:
            "A window where you type commands, like node serve.mjs. VS Code has one built in.",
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
    lead: "From digital artist to generative artist. Eight steps, about 75 minutes, in your browser on any device.",
    body: "You already know color, composition and layers. Generative art adds one idea: instead of making one image, you make a set of rules that makes many images, every one of them yours. The first five steps teach you how those rules work. The last three set you up to make your own.",
    parts: [
        {
            id: "understand",
            heading: "Understand",
            line: "How code draws, repeats, uses chance, and carries your style.",
            steps: [1, 2, 3, 4, 5] as const,
        },
        {
            id: "workspace",
            heading: "Your workspace",
            line: "Read a whole piece, start your own in Studio, and work on your own computer.",
            steps: [6, 7, 8] as const,
        },
    ],
    whatYoullLearn: [
        "how code draws a picture",
        "how to repeat and vary shapes",
        "how chance and seeds work",
        "how to turn your style into rules",
        "how a complete piece is put together",
        "how to start and run your own pieces, in Studio or on your computer",
    ],
    startButton: "Start step 1",
    continueButton: (step: number) => `Continue step ${step}`,
    discordLead: "Stuck?",
    discordLink: "Ask in our Discord",
    discordSuffix: ", real people answer.",
} as const;

export const BRIDGE_STEP6_RULES = [
    {
        title: "Same every time",
        body: "every random choice comes from alea, never from the time or the screen size.",
    },
    {
        title: "Works offline",
        body: "everything the piece needs is inside the file.",
    },
    {
        title: "Says when it's done",
        body: "alea.ready() comes after the drawing.",
    },
] as const;

export const BRIDGE_STUDIO_TOUR_STEPS = [
    {
        id: "code",
        title: "Your code.",
        body: "Everything you write goes here. Swatches and draggable numbers work here too.",
        tool: "code" as const,
    },
    {
        id: "preview",
        title: "Preview and versions.",
        body: "Your piece at one seed, and sixteen more. Choose any version to see it larger.",
        tool: "seeds" as const,
    },
    {
        id: "checks",
        title: "Checks.",
        body: "The three rules, tested properly: Studio draws your piece twice to make sure it comes out the same.",
        tool: "checks" as const,
    },
    {
        id: "params",
        title: "Params.",
        body: "Settings a collector can choose at mint. Leave this empty until you want them.",
        tool: "params" as const,
    },
    {
        id: "drafts",
        title: "Your drafts.",
        body: "Every piece you start lives here, saved in this browser. Export saves a file; Import opens one.",
        tool: "preview" as const,
    },
] as const;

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
        intro: "Next to your preview are 16 versions of this piece. Each comes from a different seed, a code that steers every random choice. The same seed always draws exactly the same picture, on any computer, forever. When someone mints your piece, their seed is the fingerprint of their own mint transaction on Tezos. Every transaction on Tezos gets its own fingerprint, secured by the same cryptography that protects the whole blockchain, so every mint gets its own seed and its own version.",
        insideTheCode: {
            lead: "Here's what's new in this step.",
            items: [
                {
                    code: "alea.seed",
                    explanation:
                        "This version's seed. In the course and in Studio it's a test seed. On a minted piece, it's the fingerprint of that mint's transaction.",
                    matchLines: [],
                },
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
            question: "Where does a minted piece's seed come from?",
            options: [
                {
                    id: "tx",
                    label: "The fingerprint of its own mint transaction on Tezos",
                    correct: true,
                    feedback:
                        "Right. Every transaction has its own fingerprint, so every mint draws its own version, and anyone can redraw it from that seed forever.",
                },
                {
                    id: "artist",
                    label: "The artist picks one for each mint",
                    correct: false,
                    feedback:
                        "The artist designs the rules. The seed comes from the mint transaction itself, so no two mints share one.",
                },
                {
                    id: "time",
                    label: "The time of the mint",
                    correct: false,
                    feedback:
                        "Time can repeat across mints. The seed is the mint transaction's own fingerprint, which never repeats.",
                },
            ],
        },
        whatYouLearned:
            "Every mint gets its own seed from Tezos itself, and every seed redraws exactly, forever.",
        glossaryTerms: ["seed", "piece"],
    },
    {
        number: 5,
        slug: "05-your-rules",
        title: "Your rules",
        time: "12 min",
        youllBeAbleTo: "turn your style into rules and curate the range they make.",
        whereYoureHeadedAlt:
            "Sixteen versions of a scattered composition side by side, each different and all clearly the same artist's work.",
        referenceImage: "/bridge/ref/span-5.png",
        intro: "Start with what makes your work yours: your colors. Then set the limits: how sparse, how full, how big. Then look at the result the way a curator would. Any of these versions could be the one someone sees. If one doesn't feel like yours, your rules allow too much.",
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
                {
                    code: "const density",
                    explanation:
                        "Names how full this version came out (Sparse, Balanced or Dense), based on where its count landed between your limits.",
                    matchLines: ["const density ="],
                },
                {
                    code: "alea.features({ Palette: paletteIndex + 1, Density: density })",
                    explanation:
                        "Traits: labels that tell people which palette and density a version has.",
                    matchLines: ["alea.features({ Palette: paletteIndex + 1, Density: density });"],
                },
            ],
        },
        mode: "steps",
        steps: [
            {
                id: "s5-palettes",
                text: "Make the palettes yours, with colors from your own work.",
                highlightVars: ["palettes"],
            },
            {
                id: "s5-limits",
                text: "Set your limits: change at least two of minCount, maxCount, minSize, maxSize, squareChance.",
                highlightVars: ["minCount", "maxCount", "minSize", "maxSize", "squareChance"],
            },
            {
                id: "s5-curate",
                text: 'Choose "Show more" at least three times and tighten anything that lets a weak version through.',
                highlightVars: ["minCount", "maxCount", "minSize", "maxSize", "squareChance"],
            },
        ],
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
                    feedback: "Someone might see exactly that one. Tighten the rule.",
                },
            ],
        },
        whatYouLearned:
            "In generative art, style lives in the rules, and your job is designing a range.",
        glossaryTerms: ["generator", "trait", "piece", "seed"],
    },
    {
        number: 6,
        slug: "06-anatomy-of-a-piece",
        title: "Anatomy of a piece",
        time: "10 min",
        youllBeAbleTo: "read a complete Aleatory piece and explain what each part does.",
        whereYoureHeadedAlt:
            "A complete Aleatory piece in the editor, with its four parts labelled: page, setup, your art, and ready.",
        referenceImage: "/bridge/ref/span-6.png",
        intro: "Until now, the setup at the top was folded away. Here's the whole file. Every Aleatory piece is one HTML file with everything it needs inside it. That's why it can live on the blockchain and keep working without us, or any website.",
        insideTheCode: {
            lead: "The whole file, part by part.",
            items: [
                {
                    id: "page",
                    code: "The page",
                    explanation:
                        "<!doctype html>, <style> and <canvas>. An ordinary web page, holding one canvas to draw on.",
                    matchLines: ["<!doctype html>", "<canvas"],
                    gutterLabel: "Page",
                },
                {
                    id: "setup",
                    code: "Setup",
                    explanation:
                        "The canvas sizing and the circle, square and fillBackground helpers. Plain drawing code, written once so the steps could start simple. You can change any of it, and now you can see it.",
                    matchLines: [
                        "const canvas = document.getElementById",
                        "function fillBackground",
                    ],
                    gutterLabel: "Setup",
                },
                {
                    id: "alea",
                    code: "alea",
                    explanation:
                        "Aleatory gives every piece this one object. It holds the seed and every chance tool you've used: randBetween, randInt, pick, chance, features, ready. Every random choice comes from it, which is what makes each seed draw the same picture every time.",
                    matchLines: ["const alea = window.$alea;"],
                    gutterLabel: "alea",
                },
                {
                    id: "art",
                    code: "Your art",
                    explanation:
                        'Everything under "Your art starts here". This is the part that\'s yours.',
                    matchLines: ["// --- Your art starts here ---", "const background ="],
                    gutterLabel: "Your art",
                },
                {
                    id: "ready",
                    code: "alea.ready()",
                    explanation:
                        "The last line. It says the drawing is finished, so the image can be captured.",
                    matchLines: ["alea.ready();"],
                    gutterLabel: "Ready",
                },
            ],
        },
        mode: "steps",
        steps: [
            {
                id: "s6-parts",
                text: "Open all four parts in Inside the code.",
                highlightVars: [],
            },
            {
                id: "s6-break-det",
                text: "Break the first rule on purpose: type Math.random() anywhere in your art, and watch the check. Then delete it.",
                highlightVars: [],
            },
            {
                id: "s6-break-cap",
                text: "Break the last rule: delete alea.ready(); and watch the check. Then put it back.",
                highlightVars: [],
            },
        ],
        quiz: {
            question: "Why does every random choice come from alea?",
            options: [
                {
                    id: "same",
                    label: "So the same seed always draws the same picture",
                    correct: true,
                    feedback:
                        "Exactly. The seed steers alea, so the picture can be redrawn the same way, forever.",
                },
                {
                    id: "faster",
                    label: "Because it's faster",
                    correct: false,
                    feedback: "Speed isn't it. alea follows the seed, so every redraw matches.",
                },
            ],
        },
        whatYouLearned:
            "A piece is one self-contained file: a page, some setup, alea, your art, and ready.",
        glossaryTerms: ["param", "alea", "piece"],
    },
    {
        number: 7,
        slug: "07-your-studio",
        title: "Your Studio",
        time: "10 min",
        youllBeAbleTo: "start a piece of your own in Studio and find your way around.",
        whereYoureHeadedAlt:
            "Aleatory Studio with a new piece open: the code on one side, the preview and sixteen versions on the other.",
        referenceImage: "/bridge/ref/span-7.png",
        intro: "Studio is a full workspace in your browser. Your pieces save in this browser as you work, and you can export them as files at any time. Start a piece of your own from a starter template. Pick the one closest to how you already work.",
        mode: "steps",
        steps: [
            {
                id: "s7-create",
                text: "Pick a template and create your piece.",
                highlightVars: [],
            },
            {
                id: "s7-tour",
                text: "Take the Studio tour.",
                highlightVars: [],
            },
        ],
        quiz: {
            question: "Where are your Studio drafts saved?",
            options: [
                {
                    id: "browser",
                    label: "In this browser, and I can export them as files",
                    correct: true,
                    feedback: "Right. They're private to this browser until you export or publish.",
                },
                {
                    id: "servers",
                    label: "On Aleatory's servers",
                    correct: false,
                    feedback:
                        "They stay in your browser. Export a file to keep a copy anywhere else.",
                },
            ],
        },
        whatYouLearned: "Studio is a complete workspace, and you have a piece of your own in it.",
        glossaryTerms: ["template"],
    },
    {
        number: 8,
        slug: "08-your-own-computer",
        title: "Your own computer",
        time: "15 min",
        youllBeAbleTo: "run and edit your piece on your own computer.",
        intro: "Studio is all you need, and if you're happy in the browser, you can skip this step. Many artists like working on their own computer, with an editor they can set up their way. Here's how to set that up for Aleatory. It takes two free installs and one download.",
        mode: "steps",
        steps: [
            {
                id: "s8-download",
                text: "Download your starter kit.",
                highlightVars: [],
            },
            {
                id: "s8-running",
                text: "Get it running: your piece draws at localhost:4321.",
                highlightVars: [],
            },
        ],
        quiz: {
            question:
                "You change a color in VS Code and save. The browser still shows the old color. What now?",
            options: [
                {
                    id: "refresh",
                    label: "Refresh the browser",
                    correct: true,
                    feedback: "Right. Save, then refresh.",
                },
                {
                    id: "restart",
                    label: "Restart Node.js",
                    correct: false,
                    feedback: "The server keeps running. Save, then refresh the browser.",
                },
            ],
        },
        whatYouLearned: "You have a workspace of your own, in Studio, on your computer, or both.",
        glossaryTerms: ["starter-kit", "terminal"],
    },
] as const;

export const BRIDGE_DONE = {
    title: "You're set up.",
    body: "You know how a generative piece works, from a single circle to a complete file, and you have a workspace of your own with a piece started in it. Everything from here is your work.",
    primaryWithDraft: "Open my piece",
    primaryWithoutDraft: "Start a piece in Studio",
    nextLinks: [
        {
            title: "How alea works",
            href: "/docs/interface",
            description: "Every tool your code can use, in detail.",
        },
        {
            title: "Libraries",
            href: "/docs/libraries",
            description: "Use p5.js, three.js and more without breaking the rules.",
        },
        {
            title: "Params",
            href: "/docs/params",
            description: "Let collectors choose settings at mint.",
        },
        {
            title: "Starter kits",
            href: "/templates",
            description: "Every template, for every way of working.",
        },
    ] as const,
    shareLine: "From digital artist to generative artist, on Aleatory",
    genuaryLine: "Genuary is on. Make something for today's prompt.",
} as const;

export const BRIDGE_CONTEXT = {
    label: "Copy Aleatory context",
    note: "Using an AI assistant? Paste this in first so it knows how Aleatory pieces work.",
    step8Note: "Paste this in before your first question.",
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
