import type { Metadata } from "next";
import { DocPage } from "@/components/docs/DocPage";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { GENUARY_DAILY_DRAW_COPY } from "@/lib/genuary";
import { isCupVisible, isRulesVisible, isWrappedOpen } from "@/lib/genuary-cup-visibility";

/** The Genuary tabs follow the calendar, so this page cannot stay as it was built. */
export const revalidate = 3600;

export const metadata: Metadata = {
    alternates: { canonical: "/docs/genuary-draw" },
    title: "Genuary 2027 Draw Specification",
    description: GENUARY_DAILY_DRAW_COPY,
    openGraph: {
        type: "website",
        title: "Genuary 2027 Draw Specification",
        description: GENUARY_DAILY_DRAW_COPY,
    },
};

export default function GenuaryDrawDocPage() {
    return (
        <>
            <GenuaryNav
                showCup={isCupVisible()}
                showRules={isRulesVisible()}
                showWrapped={isWrappedOpen()}
            />
            <DocPage file="genuary/draw.md" belowSubNav />
        </>
    );
}
