"use client";

import type { ReactNode } from "react";
import { useWallet } from "@/context/WalletContext";

/** Words for a wallet's page: `own` to the person connected with it, `others` to everybody else. */
export function ByViewer({
    wallet,
    own,
    others,
}: {
    wallet: string;
    own: ReactNode;
    others: ReactNode;
}) {
    const { address } = useWallet();
    return address === wallet ? own : others;
}
