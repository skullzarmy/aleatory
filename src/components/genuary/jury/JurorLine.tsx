"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import type { JuryCall } from "@/lib/genuary-jury-desk";
import { FOCUS } from "../style";

/** What the jury page wants from a wallet, or null while that is not known. */
export async function fetchCall(wallet: string): Promise<JuryCall> {
    try {
        const res = await fetch(`/api/genuary/jury/call?wallet=${wallet}`);
        return res.ok ? ((await res.json()) as { call: JuryCall }).call : null;
    } catch {
        return null;
    }
}

/** The way to the ballot, for a connected jury wallet and nobody else. */
export function JurorLine() {
    const { address } = useWallet();
    const [heard, setHeard] = useState<{ wallet: string; call: JuryCall } | null>(null);

    useEffect(() => {
        if (!address) return;
        let live = true;
        void fetchCall(address).then((call) => {
            if (live) setHeard({ wallet: address, call });
        });
        return () => {
            live = false;
        };
    }, [address]);

    if (!heard?.call || heard.wallet !== address) return null;
    return (
        <p className="mt-3 text-base font-semibold text-foreground">
            You&apos;re on the jury!{" "}
            <Link
                href="/genuary/jury"
                className={`inline-flex min-h-[24px] items-center rounded text-genuary underline underline-offset-4 hover:opacity-80 ${FOCUS}`}
            >
                {heard.call === "vote" ? "Vote now" : "See this week's pieces"}
            </Link>
        </p>
    );
}
