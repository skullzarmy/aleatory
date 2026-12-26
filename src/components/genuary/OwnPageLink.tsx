"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useWallet } from "@/context/WalletContext";
import { ALBUM_BUTTON } from "./album";
import { FOCUS } from "./style";

/** The way to your own page under `path`, from any page but that one. */
export function OwnPageLink({
    shown,
    path,
    own,
    start,
    button = false,
}: {
    /** The wallet whose page this is, on a wallet's page. */
    shown?: string;
    path: string;
    /** With a wallet connected, and without one. */
    own: ReactNode;
    start: string;
    /** As the one thing to press on a dark panel. */
    button?: boolean;
}) {
    const { address, restoring } = useWallet();
    if (shown && address === shown) return null;
    return (
        <Link
            href={address ? `${path}/${address}` : path}
            className={
                button
                    ? // Whose card this is takes a moment to know, and the space is kept for it.
                      `${ALBUM_BUTTON} ${shown && restoring ? "invisible" : ""}`
                    : `inline-flex min-h-[44px] items-center rounded text-sm font-semibold text-genuary underline underline-offset-4 hover:opacity-80 ${FOCUS}`
            }
        >
            {address ? own : start}
        </Link>
    );
}
