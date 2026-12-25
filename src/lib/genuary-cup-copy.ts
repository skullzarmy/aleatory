/** The words for a `CupMintEffect`. Kept off the counting core so client code can import it. */
import type { CupExclusionCode } from "./genuary-cup-core.mjs";
import type { CupMintEffect, CupPlace } from "./genuary-cup-projection";
import { formatTezFixed } from "./utils";

export function ordinal(n: number): string {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    return `${n}${suffix}`;
}

/** An amount worth saying: null when it is absent or rounds to nothing. */
export function tez(mutez: string | null): string | null {
    if (mutez === null) return null;
    const text = formatTezFixed(mutez);
    return Number(text) > 0 ? `${text} ꜩ` : null;
}

/** ", just 2.40 ꜩ behind 1st" and the like, or nothing when there is no gap to name. */
export function behindText(rank: number, behindMutez: string | null): string {
    const behind = tez(behindMutez);
    return behind ? `, just ${behind} behind ${ordinal(rank - 1)}` : "";
}

const gap = (place: CupPlace) => behindText(place.rank, place.behindMutez);

const NOT_COUNTED: Partial<Record<CupExclusionCode, string>> = {
    "own-generator": "This one's yours, so it doesn't count toward your Cup score.",
    "linked-wallet":
        "You and this artist share linked wallets, so this one doesn't count toward your Cup score.",
    ineligible: "This wallet isn't in the running for the Collector's Cup.",
    disqualified: "This wallet isn't in the running for the Collector's Cup.",
};

/** Before the signature. Null when there is nothing true and useful to say. */
export function cupPreviewLine(effect: CupMintEffect, connected: boolean): string | null {
    if (!effect.counts) return NOT_COUNTED[effect.code] ?? null;
    const { before, after } = effect;
    const place = ordinal(after.rank);
    const lead = tez(after.leadMutez);

    if (!connected) return `Collect this and you're in ${place} place${gap(after)}.`;
    if (after.rank === 1) {
        if (before?.rank === 1) {
            return `You're in 1st! Collect this to ${lead ? `lead by ${lead}` : "stay there"}.`;
        }
        return `Collect this to take 1st place.${lead ? ` You'd lead by ${lead}.` : ""}`;
    }
    if (!before) return `Collect this to jump in at ${place}${gap(after)}.`;
    if (after.rank < before.rank) {
        return `Collect this to climb from ${ordinal(before.rank)} to ${place}${gap(after)}.`;
    }
    const behind = tez(after.behindMutez);
    const next = ordinal(after.rank - 1);
    return `You're in ${place}. Collect this to ${behind ? `get within ${behind} of` : "tie"} ${next}.`;
}

/** After the mint has landed. Null for a mint the Cup leaves out. */
export function cupSettledLine(effect: CupMintEffect): string | null {
    if (!effect.counts) return null;
    const { before, after } = effect;
    const place = ordinal(after.rank);

    if (after.rank === 1) {
        const lead = tez(after.leadMutez);
        const news = before?.rank === 1 ? "Still in 1st!" : "You just took 1st place!";
        return lead ? `${news} You lead by ${lead}.` : news;
    }
    if (!before) return `You're on the board in ${place}${gap(after)}.`;
    if (after.rank < before.rank) {
        const behind = tez(after.behindMutez);
        const jump = `You jumped from ${ordinal(before.rank)} to ${place}!`;
        return behind ? `${jump} ${behind} to ${ordinal(after.rank - 1)}.` : jump;
    }
    return `You're in ${place}${gap(after)}.`;
}
