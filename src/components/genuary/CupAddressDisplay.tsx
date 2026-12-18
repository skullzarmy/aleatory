"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { Avatar } from "@/components/account/Avatar";
import { shortAddress } from "@/lib/utils";

export const TEZOS_ADDRESS_RE = /^(tz[1-4]|KT1)[1-9A-HJ-NP-Za-km-z]{33}$/;

export type CupAddressLinkTarget = "cup-wallet" | "wallet";

/**
 * Displays a Tezos address as its resolved `.tez` name or shortened address
 * (`tz1abc…wxyz`), with the full address in its accessible name and a copy button.
 * `withAvatar` adds the shared account Avatar (profile picture, hackatar or
 * initial) in front of the name.
 */
export function CupAddressDisplay({
    address,
    name,
    linkTarget,
    withAvatar = false,
    avatarSize = 20,
    className = "",
}: {
    address: string;
    name?: string | null;
    linkTarget?: CupAddressLinkTarget;
    withAvatar?: boolean;
    avatarSize?: number;
    className?: string;
}) {
    const [copied, setCopied] = useState(false);
    const safeAddress = TEZOS_ADDRESS_RE.test(address) ? address.replace(/[^A-Za-z0-9]/g, "") : "";
    const displayAddress = safeAddress || address;
    const label = name || shortAddress(displayAddress);
    const resolvedHref =
        linkTarget && safeAddress
            ? linkTarget === "cup-wallet"
                ? `/genuary/cup/wallet/${encodeURIComponent(safeAddress)}`
                : `/wallet/${encodeURIComponent(safeAddress)}`
            : null;

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(displayAddress);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable in restricted browser context.
        }
    }

    return (
        <span
            title={displayAddress}
            className={`inline-flex max-w-full items-center gap-1.5 ${className}`}
        >
            {withAvatar && safeAddress && (
                <Avatar address={safeAddress} size={avatarSize} fallback={name ?? undefined} />
            )}
            {resolvedHref ? (
                <Link
                    href={resolvedHref}
                    className="truncate rounded font-mono text-sm font-medium text-foreground underline decoration-border underline-offset-4 hover:text-genuary hover:decoration-genuary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                    {label}
                    {label !== displayAddress && (
                        <span className="sr-only"> ({displayAddress})</span>
                    )}
                </Link>
            ) : (
                <span className="truncate font-mono text-sm font-medium text-foreground">
                    {label}
                    {label !== displayAddress && (
                        <span className="sr-only"> ({displayAddress})</span>
                    )}
                </span>
            )}
            <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={copied ? `Copied ${displayAddress}` : `Copy address ${displayAddress}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
                {copied ? (
                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
            </button>
        </span>
    );
}
