import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/components/docs/DocPage";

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
        <DocPage file="genuary/draw.md">
            <Link href="/genuary" className="underline hover:text-foreground">
                Genuary 2027
            </Link>
            <Link href="/docs/genuary-tags" className="underline hover:text-foreground">
                Entry spec
            </Link>
        </DocPage>
    );
}
