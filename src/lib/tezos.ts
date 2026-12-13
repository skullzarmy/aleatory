/**
 * New to Tezos (/tezos) evergreen content module, verified ecosystem directory, and cost helpers.
 */
import { BRAND, OBJKT_URL } from "./config";
import { COST_PER_BYTE, ORIGINATION_OVERHEAD_BYTES } from "./plan";
import { formatTez } from "./utils";

export type TezosPathId = "collect" | "create";

export interface TezosWalletOption {
    readonly id: "temple" | "kukai" | "umami" | "signet";
    readonly name: string;
    readonly kind: string;
    readonly summary: string;
    readonly href: string;
    readonly domain: string;
}

export interface TezosExploreItem {
    readonly id: string;
    readonly group: string;
    readonly name: string;
    readonly hook: string;
    readonly href: string;
    readonly domain: string;
    readonly icon?: "tzct";
    readonly featured?: boolean;
}

export interface TezosFaqItem {
    readonly id: string;
    readonly question: string;
    readonly answer: string;
    readonly link?: { readonly label: string; readonly href: string; readonly external?: boolean };
}

export const TEZOS_SAMPLE_SKETCH_BYTES = {
    small: 5_000,
    medium: 20_000,
} as const;

/** Storage burn in tez for a generator of `sketchBytes`, using chain `costPerByte` mutez. */
export function estimatePublishTez(
    sketchBytes: number,
    costPerByteMutez: number = COST_PER_BYTE,
): string {
    const totalBytes = ORIGINATION_OVERHEAD_BYTES + sketchBytes;
    return formatTez(totalBytes * costPerByteMutez);
}

export const TEZOS_WALLETS: readonly TezosWalletOption[] = [
    {
        id: "temple",
        name: "Temple",
        kind: "Browser extension & mobile",
        summary: "Browser extension and mobile wallet, and the usual starting point on Tezos.",
        href: "https://www.templewallet.com/",
        domain: "templewallet.com",
    },
    {
        id: "kukai",
        name: "Kukai",
        kind: "Web & iOS app",
        summary: "Runs straight in your browser with no extension needed, plus a full iOS app.",
        href: "https://wallet.kukai.app/",
        domain: "wallet.kukai.app",
    },
    {
        id: "umami",
        name: "Umami",
        kind: "Desktop & mobile app",
        summary: "Dedicated desktop and mobile wallet app built for Tezos.",
        href: "https://www.umamiwallet.com/",
        domain: "umamiwallet.com",
    },
    {
        id: "signet",
        name: "Signet",
        kind: "Open-source desktop",
        summary: "Free, open-source Tezos desktop wallet for macOS, Windows, Linux, and FreeBSD.",
        href: "https://signetwallet.org/",
        domain: "signetwallet.org",
    },
] as const;

/**
 * Tezos art ecosystem directory. Adding a card is one entry here.
 * Every URL is verified live; brand URLs come from `src/lib/config.ts`.
 */
export const TEZOS_EXPLORE_ITEMS: readonly TezosExploreItem[] = [
    {
        id: "tezonia",
        group: "Wander",
        name: "Tezonia",
        hook: "A 2D game world to walk around popular Tezos haunts and art.",
        href: "https://tezonia.thetezos.com/",
        domain: "tezonia.thetezos.com",
        featured: true,
    },
    {
        id: "tezos-home",
        group: "Start here",
        name: "tezos.com",
        hook: "What Tezos is, straight from the source.",
        href: "https://tezos.com/",
        domain: "tezos.com",
    },
    {
        id: "rejkt",
        group: "Discover art",
        name: "REJKT",
        hook: "Art discovery across Tezos.",
        href: "https://rejkt.xyz/",
        domain: "rejkt.xyz",
    },
    {
        id: "tezcity",
        group: "Community",
        name: "TezCity (TZCT)",
        hook: "Tezos social feed and artist community.",
        href: BRAND.tezcity,
        domain: "tezcity.com",
        icon: "tzct",
    },
    {
        id: "teia",
        group: "Collect and trade",
        name: "Teia",
        hook: "Community-run marketplace, the rebuild of HEN.",
        href: "https://teia.art/",
        domain: "teia.art",
    },
    {
        id: "objkt",
        group: "Collect and trade",
        name: "objkt",
        hook: `The largest Tezos marketplace; ${BRAND.name} pieces show up there too.`,
        href: `${OBJKT_URL.mainnet}/`,
        domain: "objkt.com",
    },
] as const;

export const TEZOS_GUIDE = {
    route: "/tezos",

    meta: {
        title: "New to Tezos",
        description: `Set up a Tezos wallet in about ten minutes to publish on-chain generative art or collect on ${BRAND.name}.`,
    },

    hero: {
        eyebrow: "GETTING STARTED · ABOUT 10 MINUTES",
        title: "New to Tezos?",
        subtitle: "You'll be set up in about ten minutes.",
        summary:
            "Tezos is a blockchain with low fees where generative art is stored on chain for good.",
    },

    paths: {
        heading: "Pick your path",
        subheading:
            "Choose what you want to do first. The five steps below highlight what matters for you.",
        options: [
            {
                id: "collect" as TezosPathId,
                label: "I want to collect",
                steps: "Wallet → tez → connect → collect",
                summary: "Set up a wallet, add a few tez, and collect on-chain editions.",
                targetHref: "#step-5-collect",
            },
            {
                id: "create" as TezosPathId,
                label: "I want to make art",
                steps: "Wallet → tez → connect → Studio → publish",
                summary: `Set up a wallet, write a generator in ${BRAND.name} Studio, and publish it on chain.`,
                targetHref: "#step-5-create",
            },
        ] as const,
    },

    steps: {
        step1: {
            number: "1",
            title: "Get a wallet",
            intro: "A wallet is a key you hold. Nobody issues it, nobody can freeze it, and any of these three works here.",
        },
        step2: {
            number: "2",
            title: "Protect it",
            lead: "Write your recovery phrase on paper, keep it somewhere you would keep a passport, and never type it into anything. Anyone who has it has everything in the wallet, permanently.",
            warning:
                "Nobody legitimate will ever ask you for that phrase. Not us, not support, not an artist, not a moderator in a chat. Every single person who asks is stealing from you.",
        },
        step3: {
            number: "3",
            title: "Get some tez",
            intro: "Tez (XTZ) is the coin Tezos runs on. Buy XTZ on an exchange available in your country and withdraw it to your wallet address, or buy directly inside a wallet that offers it.",
            costsHeading: "What things cost here",
            mintLabel: "Minting or collecting a piece",
            mintValue: "Artist's price + 0.1 tez",
            mintNote:
                "Includes the 0.1 tez render fee plus a small network fee. Your wallet shows the exact total before you approve.",
            publishSmallLabel: "Publishing a 5 KB generator",
            publishMediumLabel: "Publishing a 20 KB generator",
            publishNote:
                "One-off Tezos storage burn paid once when you publish. Studio quotes the exact amount for your file before you sign.",
        },
        step4: {
            number: "4",
            title: "Connect",
            intro: "Press Connect at the top of any page and approve in your wallet. We see your public wallet address and nothing else.",
            buttonLabel: "Connect wallet",
            connectingLabel: "Connecting...",
            connectedTitle: "You're connected",
            connectedNote: "Your wallet is ready for Studio and collecting.",
        },
        step5: {
            number: "5",
            title: "Do the thing",
            collect: {
                heading: "For collectors",
                summary: "Browse live generators or see pieces listed by collectors.",
                links: [
                    { label: "Browse generators", href: "/explore" },
                    { label: "Open market", href: "/market" },
                ] as const,
            },
            create: {
                heading: "For creators",
                summary: `Build a generator in ${BRAND.name} Studio or start from a template.`,
                primary: { label: "Open Studio", href: "/studio" },
                secondary: [
                    { label: "Learn to make generative art", href: "/bridge" },
                    { label: "Starter kits", href: "/templates" },
                ] as const,
            },
        },
    },

    explore: {
        heading: "Explore Tezos",
        subheading:
            "Tezos is a whole generative art world beyond this site. Start in Tezonia or browse the wider ecosystem.",
        walletsLabel: "Wallets",
    },

    ownership: {
        heading: "What you own",
        sentences: [
            "A public on-chain record says this piece is yours, which anyone can verify and nobody can quietly edit.",
            `For work made on ${BRAND.name}, the code that draws your piece is stored on Tezos alongside it, so it does not depend on any server staying online.`,
            "Owning the piece is not owning the copyright, in the same way that owning a print is not owning the right to reproduce it.",
        ] as const,
    },

    faq: {
        heading: "FAQ",
        items: [
            {
                id: "energy",
                question: "What about energy use?",
                answer: "Tezos has never used proof-of-work mining. It settles by proof of stake, using a tiny fraction of the energy per transaction, closer to sending an email than to Bitcoin.",
            },
            {
                id: "why-tezos",
                question: "Why Tezos?",
                answer: "Low storage and transaction fees make it practical to store full generative code on chain, and Tezos has a long-running generative art community.",
            },
            {
                id: "real-or-test",
                question: "Is this a real wallet or a test one?",
                answer: "On mainnet, your wallet holds real tez and every publish or mint is permanent. If you want to practice first, shadownet.aleatory.art runs on Tezos's test network with test coins.",
            },
            {
                id: "lost-phrase",
                question: "What if I lose my recovery phrase?",
                answer: "Nobody can recover it or reset it for you. Keep a paper copy offline before putting tez in the wallet.",
            },
            {
                id: "tez-name",
                question: "What's a .tez name?",
                answer: `A human-readable name for your Tezos address, registered through Tezos Domains or hack.tez. ${BRAND.name} resolves .tez names automatically and displays them on your profile and generator pages.`,
                link: { label: "Tezos Domains", href: "https://tezos.domains/", external: true },
            },
        ] as readonly TezosFaqItem[],
    },

    closingCtas: {
        studio: { label: "Open Studio", href: "/studio" },
        browse: { label: "Look at the work", href: "/explore" },
        tezonia: { label: "Wander Tezonia", href: "https://tezonia.thetezos.com/" },
        about: { label: `How ${BRAND.name} works`, href: "/about" },
    },
} as const;
