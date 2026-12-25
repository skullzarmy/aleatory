"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { StampRow } from "./StampRow";
import type { ParticipationSummary } from "@/lib/genuary-streaks";

type LookupState =
    | { status: "idle" }
    | { status: "loading" }
    | { status: "invalid" }
    | { status: "empty"; address: string; resolvedFrom?: string }
    | { status: "found"; data: ParticipationSummary }
    | { status: "error"; message: string };

/**
 * Interactive participation checker on `/genuary`. Resolves `.tez` and `hack.tez`
 * names server-side through `/api/genuary/participation`.
 */
export function ParticipationTracker() {
    const [query, setQuery] = useState("");
    const [state, setState] = useState<LookupState>({ status: "idle" });

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) {
            setState({ status: "invalid" });
            return;
        }
        setState({ status: "loading" });
        try {
            const res = await fetch(`/api/genuary/participation?q=${encodeURIComponent(trimmed)}`);
            const body = (await res.json()) as {
                ok?: boolean;
                reason?: string;
                data?: ParticipationSummary;
            };
            if (!res.ok || !body.ok || !body.data) {
                if (body.reason === "invalid") {
                    setState({ status: "invalid" });
                } else if (body.reason === "not-found") {
                    setState({
                        status: "error",
                        message: "Could not resolve that .tez name to a Tezos address.",
                    });
                } else {
                    setState({
                        status: "error",
                        message: "Could not check participation right now.",
                    });
                }
                return;
            }
            if (body.data.totalDays === 0) {
                setState({
                    status: "empty",
                    address: body.data.address,
                    resolvedFrom: body.data.resolvedFrom,
                });
                return;
            }
            setState({ status: "found", data: body.data });
        } catch {
            setState({ status: "error", message: "Could not check participation right now." });
        }
    }

    return (
        <section
            aria-labelledby="genuary-tracker-heading"
            className="mx-auto max-w-7xl px-4 pt-14 sm:pt-16"
        >
            <div className="rounded-xl border border-border bg-card-background p-6 sm:p-8">
                <h2
                    id="genuary-tracker-heading"
                    className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
                >
                    Check participation
                </h2>

                <form
                    onSubmit={(e) => void handleSubmit(e)}
                    className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                    <div className="flex-1">
                        <label
                            htmlFor="genuary-participation-input"
                            className="block text-xs font-medium text-muted-foreground"
                        >
                            Tezos address or .tez name
                        </label>
                        <input
                            id="genuary-participation-input"
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="tz1… or name.tez"
                            autoComplete="off"
                            spellCheck={false}
                            className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={state.status === "loading"}
                        className="inline-flex min-h-[42px] items-center justify-center rounded-md bg-genuary px-5 py-2 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                        {state.status === "loading" ? "Checking…" : "Check"}
                    </button>
                </form>

                <div className="mt-5" aria-live="polite">
                    {state.status === "invalid" && (
                        <p className="text-sm text-destructive">
                            That doesn&apos;t look like a Tezos address or a .tez name.
                        </p>
                    )}
                    {state.status === "error" && (
                        <p className="text-sm text-destructive">{state.message}</p>
                    )}
                    {state.status === "empty" && (
                        <p className="text-sm text-muted-foreground">
                            No Genuary 2027 entries for this address yet.{" "}
                            <Link
                                href={`/wallet/${encodeURIComponent(state.address)}`}
                                className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                            >
                                View wallet
                            </Link>{" "}
                            or{" "}
                            <Link
                                href={`/genuary/stamps/${encodeURIComponent(state.address)}`}
                                className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                            >
                                open its stamp card
                            </Link>
                        </p>
                    )}
                    {state.status === "found" && (
                        <div className="space-y-3">
                            <StampRow
                                daysEntered={state.data.daysEntered}
                                totalDays={state.data.totalDays}
                                currentStreak={state.data.currentStreak}
                                longestStreak={state.data.longestStreak}
                            />
                            <p className="text-xs text-muted-foreground">
                                {state.data.resolvedFrom ? `${state.data.resolvedFrom} · ` : ""}
                                <Link
                                    href={`/wallet/${encodeURIComponent(state.data.address)}`}
                                    className="font-mono font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                >
                                    {state.data.address}
                                </Link>{" "}
                                ·{" "}
                                <Link
                                    href={`/genuary/stamps/${encodeURIComponent(state.data.address)}`}
                                    className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                                >
                                    Stamp card
                                </Link>
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
