import type { Metadata } from "next";
import Link from "next/link";
import { DocPage } from "@/components/docs/DocPage";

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
        <DocPage file="genuary/cup.md">
            <Link href="/genuary/cup" className="underline hover:text-foreground">
                Collector&apos;s Cup
            </Link>
            <Link href="/genuary/cup/rules" className="underline hover:text-foreground">
                Collector&apos;s Cup rules
            </Link>
            <Link href="/docs/genuary-tags" className="underline hover:text-foreground">
                Entry spec
            </Link>
        </DocPage>
    );
}
