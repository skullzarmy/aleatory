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
function tez(mutez: string | null): string | null {
    if (mutez === null) return null;
    const text = formatTezFixed(mutez);
    return Number(text) > 0 ? `${text} ꜩ` : null;
}

/** ", 2.40 ꜩ from 1st" and the like, or nothing when there is no gap to name. */
function gap(place: CupPlace): string {
    const behind = tez(place.behindMutez);
    return behind ? `, ${behind} from ${ordinal(place.rank - 1)}` : "";
}

const NOT_COUNTED: Partial<Record<CupExclusionCode, string>> = {
    "own-generator": "This is your own generator. Your Cup total counts pieces by other artists.",
    "linked-wallet":
        "Your wallet and this artist's are linked. Your Cup total counts pieces from independent wallets.",
    ineligible: "This wallet sits out the Collector's Cup.",
    disqualified: "This wallet sits out the Collector's Cup.",
};

/** Before the signature. Null when there is nothing true and useful to say. */
export function cupPreviewLine(effect: CupMintEffect, connected: boolean): string | null {
    if (!effect.counts) return NOT_COUNTED[effect.code] ?? null;
    const { before, after } = effect;
    const place = ordinal(after.rank);
    const lead = tez(after.leadMutez);

    if (!connected) {
        return after.rank === 1
            ? "A first mint here puts you in 1st."
            : `A first mint here starts you in ${place}${gap(after)}.`;
    }
    if (after.rank === 1) {
        if (before?.rank === 1) {
            return lead
                ? `You're in 1st. Mint this and you lead by ${lead}.`
                : "You're in 1st. Mint this and you hold it.";
        }
        return lead ? `Mint this and you take 1st by ${lead}.` : "Mint this and you take 1st.";
    }
    if (!before) return `Mint this and you join the board in ${place}${gap(after)}.`;
    if (after.rank < before.rank) {
        return `Mint this and you move from ${ordinal(before.rank)} to ${place}${gap(after)}.`;
    }
    return `You're in ${place}. Mint this and you're ${
        tez(after.behindMutez) ?? "level"
    } ${tez(after.behindMutez) ? "from" : "with"} ${ordinal(after.rank - 1)}.`;
}

/** After the mint has landed. Null for a mint the Cup leaves out. */
export function cupSettledLine(effect: CupMintEffect): string | null {
    if (!effect.counts) return null;
    const { before, after } = effect;
    const place = ordinal(after.rank);
    const lead = tez(after.leadMutez);

    if (after.rank === 1) {
        const ahead = lead ? `, ${lead} ahead` : "";
        return before?.rank === 1
            ? `You hold 1st in the Collector's Cup${ahead}.`
            : `You just took 1st in the Collector's Cup${ahead}.`;
    }
    if (!before) return `You're on the Collector's Cup board in ${place}${gap(after)}.`;
    if (after.rank < before.rank) {
        return `You just jumped from ${ordinal(before.rank)} to ${place} in the Collector's Cup${gap(after)}.`;
    }
    return `You're in ${place} in the Collector's Cup${gap(after)}.`;
}
