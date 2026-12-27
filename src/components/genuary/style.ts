export const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export const PRIMARY = `inline-flex min-h-[48px] items-center justify-center rounded-md bg-genuary px-6 py-3 text-base font-semibold text-genuary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 ${FOCUS}`;

export const LINK = `inline-flex min-h-[24px] items-center rounded underline underline-offset-4 hover:text-genuary ${FOCUS}`;

/** The gold of a pick: as an outline or a word, and as a fill. */
export const GOLD_EDGE = "border-[#8a6a00] dark:border-[#f7d774]";
export const GOLD_TEXT = "text-[#735800] dark:text-[#f7d774]";
export const GOLD_FILL = "border-[#8a6a00] bg-[#f7d774] text-[#17181c] dark:border-[#f7d774]";

/**
 * A headline as large as its screen takes. A wallet's name is one long word, so
 * the longest word sets the size on a narrow one, and a long line steps down.
 */
export function headlineSize(
    line: string,
    insetRem: number,
    widestRem = 68,
): { readonly fontSize: string } {
    const longest = Math.max(...line.split(" ").map((word) => word.length));
    const most = line.length > 30 ? 4.75 : 6;
    return {
        fontSize: `min(${most}rem, 12vw, calc((min(100vw, ${widestRem}rem) - ${insetRem}rem) / ${(longest * 0.58).toFixed(2)}))`,
    };
}

/** Black under words on art, deep enough for white text on any artwork. It fades out in the 7rem above them. */
export const SCRIM =
    "bg-[linear-gradient(to_top,rgb(0_0_0/0.88),rgb(0_0_0/0.68)_calc(100%-7rem),transparent)]";
