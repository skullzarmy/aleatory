import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/components/docs/DocPage";

export const metadata: Metadata = {
    alternates: { canonical: "/docs/genuary-tags" },
    title: "Genuary 2027 Tag Specification",
    description:
        "Public tag format, cutoff-block rules, and entrant crediting for Genuary 2027 on Aleatory.",
    openGraph: {
        type: "website",
        title: "Genuary 2027 Tag Specification",
        description:
            "Public tag format, cutoff-block rules, and entrant crediting for Genuary 2027 on Aleatory.",
    },
};

export default function GenuaryTagsDocPage() {
    return (
        <DocPage file="genuary/tags.md">
            <Link href="/genuary" className="underline hover:text-foreground">
                Genuary 2027
            </Link>
            <Link href="/docs/genuary-draw" className="underline hover:text-foreground">
                Draw method
            </Link>
        </DocPage>
    );
}
