/** The words for a `CupMintEffect`. Kept off the counting core so client code can import it. */
import type { ReactNode } from "react";
import type { CupExclusionCode } from "./genuary-cup-core.mjs";
import type { CupMintEffect, CupPlace } from "./genuary-cup-projection";
import { GENUARY } from "./genuary";
import { formatTezFixed } from "./utils";

export function ordinal(n: number): string {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    return `${n}${suffix}`;
}

/** In XTZ. */
export const CUP_PRIZE = GENUARY.prizes.cupPool;

/** In place of the race while nobody can say who is in it. */
export const CUP_SLOW = "Tezos is running slow. This will be back soon.";

/** What the Cup says about a mint: the news, and what comes next if anything. */
export interface CupLine {
    readonly line: ReactNode;
    readonly under: ReactNode;
    /** The mint counts, so the prize is worth naming beside it. */
    readonly racing: boolean;
}

/**
 * The tez that takes the place above. A tie leaves the earlier collector ahead,
 * so it is the first hundredth of a tez that is more than the gap.
 */
function toPass({ behindMutez }: CupPlace): ReactNode {
    const hundredths = BigInt(behindMutez ?? 0) / 10_000n + 1n;
    return (
        <>
            {formatTezFixed(hundredths * 10_000n)}
            <sub>&nbsp;XTZ</sub> more
        </>
    );
}
const above = ({ rank }: CupPlace) => ordinal(rank - 1);

const NOT_COUNTED: Partial<Record<CupExclusionCode, string>> = {
    "own-generator": "This one's yours, so it doesn't count toward your Cup score.",
    ineligible: "This wallet isn't in the running for the Collector's Cup.",
    disqualified: "This wallet isn't in the running for the Collector's Cup.",
};

/** Before the signature. Null when there is nothing true and useful to say. */
export function cupPreviewLine(effect: CupMintEffect): CupLine | null {
    if (!effect.counts) {
        const line = NOT_COUNTED[effect.code];
        return line ? { line, under: null, racing: false } : null;
    }
    const { before, after } = effect;
    const say = (line: ReactNode, under: string | null = null) => ({ line, under, racing: true });
    if (after.rank === 1) {
        return before?.rank === 1
            ? say("You're winning!", "Mint this and pull further ahead.")
            : say("Mint this and take the lead!");
    }
    if (!before) return say(`Mint this and you're in the race at ${ordinal(after.rank)}!`);
    if (after.rank < before.rank) {
        return say(`Mint this and steal ${ordinal(after.rank)} place!`);
    }
    // Counted from where they stand now, since this mint is part of getting there.
    return say(
        <>
            {toPass(before)} steals {above(before)} place!
        </>,
    );
}

/** After the mint has landed. Null for a mint the Cup leaves out. */
export function cupSettledLine(effect: CupMintEffect): CupLine | null {
    if (!effect.counts) return null;
    const { before, after } = effect;
    if (after.rank === 1) {
        const lead = after.leadMutez === null ? "0" : formatTezFixed(after.leadMutez);
        return {
            line: (
                <>
                    {before?.rank === 1 ? "Still" : "You're"} winning the {CUP_PRIZE}
                    <sub>&nbsp;XTZ</sub>!
                </>
            ),
            under:
                Number(lead) > 0 ? (
                    <>
                        2nd is only {lead}
                        <sub>&nbsp;XTZ</sub> behind you.
                    </>
                ) : null,
            racing: true,
        };
    }
    const place = ordinal(after.rank);
    return {
        line:
            before && after.rank < before.rank
                ? `You just stole ${place} place!`
                : `You're in the race at ${place}!`,
        under: (
            <>
                {toPass(after)} and {above(after)} is yours.
            </>
        ),
        racing: true,
    };
}
