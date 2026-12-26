"use client";

import { useWallet } from "@/context/WalletContext";
import { STAMPS_TO_CLAIM, stampCount } from "@/lib/genuary-stamp-progress";
import { useStampProgress } from "./useStampProgress";

/** What the way to your own card says while claims are open: only a full enough card has one. */
export function ClaimOrSee() {
    const { address } = useWallet();
    const progress = useStampProgress(address);
    return progress && stampCount(progress) >= STAMPS_TO_CLAIM ? "Claim my card" : "See my card";
}
