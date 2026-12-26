"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { useWallet } from "@/context/WalletContext";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const NOT_FOUND = "We couldn't find that wallet. Try a tz address or a .tez name.";
const FAILED = "Something went wrong. Try again.";

/** Opens the connected wallet's page under `path`, or anybody's by address or .tez name. */
export function WalletFinder({
    path,
    own,
    connectLabel,
    open,
}: {
    /** The page a wallet's own page sits under, as `/genuary/stamps`. */
    path: string;
    own: ReactNode;
    connectLabel: string;
    open: string;
}) {
    const id = useId();
    const router = useRouter();
    const { address, connect } = useWallet();
    const [query, setQuery] = useState("");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    async function find(e: FormEvent) {
        e.preventDefault();
        setMessage(null);
        setBusy(true);
        try {
            const res = await fetch(
                `/api/genuary/participation?q=${encodeURIComponent(query.trim())}`,
            );
            const body = (await res.json()) as { reason?: string; data?: { address?: string } };
            if (body.data?.address) {
                router.push(`${path}/${body.data.address}`);
                return;
            }
            setMessage(body.reason ? NOT_FOUND : FAILED);
        } catch {
            setMessage(FAILED);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="space-y-6">
            {address ? (
                <Link
                    href={`${path}/${address}`}
                    className={`inline-flex min-h-[48px] items-center justify-center rounded-md bg-genuary px-6 py-3 text-base font-semibold text-genuary-foreground transition-opacity hover:opacity-90 ${FOCUS}`}
                >
                    {own}
                </Link>
            ) : (
                <button
                    type="button"
                    onClick={() => void connect()}
                    className={`inline-flex min-h-[48px] items-center justify-center rounded-md bg-genuary px-6 py-3 text-base font-semibold text-genuary-foreground transition-opacity hover:opacity-90 ${FOCUS}`}
                >
                    {connectLabel}
                </button>
            )}
            <form onSubmit={(e) => void find(e)} className="max-w-xl space-y-2">
                <label
                    htmlFor={`${id}-wallet`}
                    className="block text-sm font-semibold text-foreground"
                >
                    Look up a wallet
                </label>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                        id={`${id}-wallet`}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="tz1… or name.tez"
                        autoComplete="off"
                        spellCheck={false}
                        required
                        aria-describedby={`${id}-message`}
                        className={`min-h-[44px] flex-1 rounded-md border border-input bg-background px-3.5 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground ${FOCUS}`}
                    />
                    <button
                        type="submit"
                        disabled={busy}
                        className={`inline-flex min-h-[44px] items-center justify-center rounded-md border border-border bg-card-background px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60 ${FOCUS}`}
                    >
                        {busy ? "Looking…" : open}
                    </button>
                </div>
                <p id={`${id}-message`} role="status" className="text-sm text-destructive">
                    {message}
                </p>
            </form>
        </div>
    );
}
