"use client";

import Link from "next/link";
import { ArrowRight, Download } from "lucide-react";
import { ShareButtons } from "@/components/ShareButtons";
import { siteUrl } from "@/lib/config";
import type { WrappedStory } from "@/lib/genuary-wrapped-read";
import { ByViewer } from "./ByViewer";
import { FOCUS } from "./style";

const LINK = `inline-flex min-h-[44px] items-center gap-2 rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 ${FOCUS}`;

/** Everything to do with a finished month: post it, keep its picture, or see the card. */
export function WrappedShare({
    story: { wallet, label, best },
}: {
    story: Pick<WrappedStory, "wallet" | "label" | "best">;
}) {
    const page = `/genuary/wrapped/${wallet}`;
    return (
        <div className="space-y-2">
            <ShareButtons
                url={`${siteUrl()}${page}`}
                text={`${label}'s Genuary Wrapped: ${best}`}
                hashtags={["#genuary", "#genuary2027"]}
            />
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                <a
                    href={`${page}/opengraph-image`}
                    download="genuary-2027-wrapped.png"
                    className={LINK}
                >
                    <Download className="h-4 w-4" aria-hidden />
                    Save image
                </a>
                <Link href={`/genuary/stamps/${wallet}`} className={LINK}>
                    <ByViewer wallet={wallet} own="See my stamp card" others="See the stamp card" />
                    <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
            </div>
        </div>
    );
}
