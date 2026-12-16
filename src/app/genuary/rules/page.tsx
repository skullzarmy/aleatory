import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocPage } from "@/components/docs/DocPage";
import { GENUARY } from "@/lib/genuary";
import { getGenuaryRehearsalInfo } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/rules" },
    title: "Genuary 2027 Official Rules",
    description: "Official rules for Genuary 2027 on Aleatory.",
    openGraph: {
        type: "website",
        title: "Genuary 2027 Official Rules",
        description: "Official rules for Genuary 2027 on Aleatory.",
    },
};

export function isGenuaryRulesVisible(): boolean {
    return GENUARY.showRules || getGenuaryRehearsalInfo().active;
}

export default function GenuaryRulesPage() {
    if (!isGenuaryRulesVisible()) notFound();
    return (
        <DocPage file="genuary/rules.md">
            <Link href="/genuary" className="underline hover:text-foreground">
                Genuary 2027
            </Link>
            <Link href="/docs/genuary-tags" className="underline hover:text-foreground">
                Entry spec
            </Link>
            <Link href="/docs/genuary-draw" className="underline hover:text-foreground">
                Draw spec
            </Link>
        </DocPage>
    );
}
