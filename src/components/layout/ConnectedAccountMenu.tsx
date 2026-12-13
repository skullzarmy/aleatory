"use client";

import { useState } from "react";
import Link from "next/link";
import { useOffers } from "@/context/OffersContext";
import { AccountName } from "@/components/account/AccountName";
import { shortAddress } from "@/lib/utils";
import { Check, ChevronDown, Copy, LogOut, Server, Settings2, Tag, User } from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function AddressLine({ address }: { address: string }) {
    const [copied, setCopied] = useState(false);

    return (
        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <span className="font-mono text-xs text-muted-foreground">{shortAddress(address)}</span>
            <button
                type="button"
                onClick={() => {
                    void navigator.clipboard.writeText(address).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1200);
                    });
                }}
                aria-label={copied ? "Address copied" : "Copy address"}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            >
                {copied ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                    <Copy className="h-3.5 w-3.5" />
                )}
            </button>
        </div>
    );
}

export function ConnectedAccountMenu({
    address,
    disconnect,
}: {
    address: string;
    disconnect: () => Promise<void>;
}) {
    const { incoming, unseen } = useOffers();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="relative inline-flex h-9 min-w-0 max-w-[8.5rem] items-center gap-2 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-accent data-[state=open]:bg-accent sm:max-w-[13rem]">
                <span className="h-2 w-2 shrink-0 rounded-full bg-success" />
                <AccountName address={address} className="truncate" />
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />

                {unseen > 0 && (
                    <span
                        aria-hidden
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-alea-600 ring-2 ring-background"
                    />
                )}
                {incoming.length > 0 && (
                    <span className="sr-only">
                        {`, ${incoming.length} ${incoming.length === 1 ? "offer" : "offers"} on your pieces${
                            unseen > 0 ? `, ${unseen} new` : ""
                        }`}
                    </span>
                )}
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-60">
                <AddressLine address={address} />
                <DropdownMenuSeparator />

                <DropdownMenuItem asChild>
                    <Link href={`/wallet/${address}`}>
                        <User />
                        Your page
                    </Link>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                    <Link href="/offers">
                        <Tag />
                        Offers
                        {incoming.length > 0 && (
                            <span className="ml-auto rounded-full bg-muted px-1.5 text-xs font-normal tabular-nums text-muted-foreground">
                                {incoming.length}
                            </span>
                        )}
                    </Link>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                    <Link href="/manage">
                        <Settings2 />
                        Manage generators
                    </Link>
                </DropdownMenuItem>

                <DropdownMenuItem asChild>
                    <Link href="/providers/mine">
                        <Server />
                        Your render provider
                    </Link>
                </DropdownMenuItem>

                <DropdownMenuSeparator />
                <DropdownMenuItem
                    onSelect={() => void disconnect()}
                    className="text-destructive focus:text-destructive"
                >
                    <LogOut />
                    Disconnect
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
