import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/components/docs/DocPage";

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
