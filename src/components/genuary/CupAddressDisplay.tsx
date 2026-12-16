"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { shortAddress } from "@/lib/utils";

/**
 * Displays a Tezos address as its resolved `.tez` name or shortened address
 * (`tz1abc…wxyz`), with the full address in its accessible name and a copy button.
 */
export function CupAddressDisplay({
    address,
    name,
    href,
    className = "",
}: {
    address: string;
    name?: string | null;
    href?: string;
    className?: string;
}) {
    const [copied, setCopied] = useState(false);
    const label = name || shortAddress(address);

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(address);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable in restricted browser context.
        }
    }

    return (
        <span className={`inline-flex max-w-full items-center gap-1.5 ${className}`}>
            {href ? (
                <Link
                    href={href}
                    title={address}
                    className="truncate font-mono text-sm font-medium text-foreground underline decoration-border underline-offset-4 hover:text-genuary hover:decoration-genuary"
                >
                    {label}
                    {label !== address && <span className="sr-only"> ({address})</span>}
                </Link>
            ) : (
                <span
                    title={address}
                    className="truncate font-mono text-sm font-medium text-foreground"
                >
                    {label}
                    {label !== address && <span className="sr-only"> ({address})</span>}
                </span>
            )}
            <button
                type="button"
                onClick={() => void handleCopy()}
                aria-label={copied ? `Copied ${address}` : `Copy address ${address}`}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground"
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
