"use client";

import Link from "next/link";
import { useWallet } from "@/context/WalletContext";

/** On somebody else's card, the way to your own. */
export function OwnStampCard({ shown }: { shown: string }) {
    const { address } = useWallet();
    if (address === shown) return null;
    return (
        <Link
            href={address ? `/genuary/stamps/${address}` : "/genuary/stamps"}
            className="inline-flex min-h-[44px] items-center rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
            {address ? "Open your card" : "Start your own card"}
        </Link>
    );
}
