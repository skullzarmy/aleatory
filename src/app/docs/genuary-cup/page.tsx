import type { Metadata } from "next";
import { DocPage } from "@/components/docs/DocPage";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { isCupVisible, isRulesVisible, isWrappedOpen } from "@/lib/genuary-cup-visibility";

/** The Genuary tabs follow the calendar, so this page cannot stay as it was built. */
export const revalidate = 3600;

export const metadata: Metadata = {
    alternates: { canonical: "/docs/genuary-cup" },
    title: "Collector's Cup counting",
    description:
        "How the Collector's Cup total is counted from chain data, so anyone can reproduce the result.",
    openGraph: {
        type: "website",
        title: "Collector's Cup counting",
        description:
            "How the Collector's Cup total is counted from chain data, so anyone can reproduce the result.",
    },
};

export default function GenuaryCupDocPage() {
    return (
        <>
            <GenuaryNav
                showCup={isCupVisible()}
                showRules={isRulesVisible()}
                showWrapped={isWrappedOpen()}
            />
            <DocPage file="genuary/cup.md" belowSubNav />
        </>
    );
}
