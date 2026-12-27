export const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export const PRIMARY = `inline-flex min-h-[48px] items-center justify-center rounded-md bg-genuary px-6 py-3 text-base font-semibold text-genuary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 ${FOCUS}`;

export const LINK = `inline-flex min-h-[24px] items-center rounded underline underline-offset-4 hover:text-genuary ${FOCUS}`;

/** The gold of a pick: as an outline or a word, and as a fill. */
export const GOLD_EDGE = "border-[#8a6a00] dark:border-[#f7d774]";
export const GOLD_TEXT = "text-[#735800] dark:text-[#f7d774]";
export const GOLD_FILL = "border-[#8a6a00] bg-[#f7d774] text-[#17181c] dark:border-[#f7d774]";
