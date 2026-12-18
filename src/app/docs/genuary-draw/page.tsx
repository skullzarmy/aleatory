import type { Metadata } from "next";
import { DocPage } from "@/components/docs/DocPage";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { isCupVisible, isRulesVisible } from "@/lib/genuary-cup-visibility";

export const metadata: Metadata = {
    alternates: { canonical: "/docs/genuary-draw" },
    title: "Genuary 2027 Draw Specification",
    description:
        "Deterministic daily random draw method, block hash seed, and transparency rules for Genuary 2027 on Aleatory.",
    openGraph: {
        type: "website",
        title: "Genuary 2027 Draw Specification",
        description:
            "Deterministic daily random draw method, block hash seed, and transparency rules for Genuary 2027 on Aleatory.",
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
