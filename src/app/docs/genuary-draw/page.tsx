import type { Metadata } from "next";
import { DocPage } from "@/components/docs/DocPage";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { GENUARY_DAILY_DRAW_COPY } from "@/lib/genuary";
import { isCupVisible, isRulesVisible } from "@/lib/genuary-cup-visibility";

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
            <GenuaryNav showCup={isCupVisible()} showRules={isRulesVisible()} />
            <DocPage file="genuary/draw.md" belowSubNav />
        </>
    );
}
