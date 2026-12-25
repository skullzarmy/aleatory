"use client";

import Link from "next/link";
import { useWallet } from "@/context/WalletContext";

/** On somebody else's page under `path`, the way to your own. */
export function OwnPageLink({
    shown,
    path,
    own,
    start,
}: {
    shown: string;
    path: string;
    /** With a wallet connected, and without one. */
    own: string;
    start: string;
}) {
    const { address } = useWallet();
    if (address === shown) return null;
    return (
        <Link
            href={address ? `${path}/${address}` : path}
            className="inline-flex min-h-[44px] items-center rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
            {address ? own : start}
        </Link>
    );
}
