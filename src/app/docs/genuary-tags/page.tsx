import type { Metadata } from "next";
import { DocPage } from "@/components/docs/DocPage";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { isCupVisible, isRulesVisible } from "@/lib/genuary-cup-visibility";

export const metadata: Metadata = {
    alternates: { canonical: "/docs/genuary-tags" },
    title: "Genuary 2027 Entry Specification",
    description:
        "How entries are counted for Genuary 2027 on Aleatory: event tag, UTC seal day, cutoff blocks, and entrant crediting.",
    openGraph: {
        type: "website",
        title: "Genuary 2027 Entry Specification",
        description:
            "How entries are counted for Genuary 2027 on Aleatory: event tag, UTC seal day, cutoff blocks, and entrant crediting.",
    },
};

export default function GenuaryTagsDocPage() {
    return (
        <>
            <GenuaryNav showCup={isCupVisible()} showRules={isRulesVisible()} />
            <DocPage file="genuary/tags.md" belowSubNav />
        </>
    );
}
