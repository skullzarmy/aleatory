"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@/context/WalletContext";
import {
    AuditLogScreen,
    BlocklistScreen,
    DrawAuditScreen,
    IneligibleScreen,
    JurorsScreen,
    PromptsScreen,
    TodayScreen,
} from "./AdminMiscScreens";
import { BallotScreen } from "./BallotScreen";
import { CupScreen } from "./CupScreen";
import { FreeEntriesScreen } from "./FreeEntriesScreen";
import { PayoutsScreen } from "./PayoutsScreen";
import { TallyScreen } from "./TallyScreen";
import type { GenuaryConsoleState } from "./types";

type AdminTab =
    | "today"
    | "free-entries"
    | "draw"
    | "ballot"
    | "tally"
    | "payouts"
    | "cup"
    | "blocklist"
    | "ineligible"
    | "prompts"
    | "jurors"
    | "audit";

const ADMIN_TABS: readonly { id: AdminTab; label: string }[] = [
    { id: "today", label: "Today" },
    { id: "free-entries", label: "Free entries" },
    { id: "draw", label: "Draw" },
    { id: "ballot", label: "Ballot" },
    { id: "tally", label: "Jury tally" },
    { id: "payouts", label: "Payouts" },
    { id: "cup", label: "Collector's Cup" },
    { id: "blocklist", label: "Blocklist" },
    { id: "ineligible", label: "Ineligible wallets" },
    { id: "prompts", label: "Prompts" },
    { id: "jurors", label: "Jurors" },
    { id: "audit", label: "Audit log" },
];

export function GenuaryConsole() {
    const { address, connect, signText } = useWallet();
    const [state, setState] = useState<GenuaryConsoleState | null>(null);
    const [loading, setLoading] = useState(true);
    const [signingIn, setSigningIn] = useState(false);
    const [authError, setAuthError] = useState<string | null>(null);
    const [tab, setTab] = useState<AdminTab>("today");

    const loadState = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch("/api/genuary/state", { cache: "no-store" });
            if (res.status === 401) {
                setState(null);
                return;
            }
            if (!res.ok) {
                const body = (await res.json().catch(() => ({}))) as { error?: string };
                setAuthError(body.error ?? "Could not load Genuary console state.");
                return;
            }
            const data = (await res.json()) as GenuaryConsoleState;
            setState(data);
            if (data.session.role === "juror") {
                setTab("ballot");
            }
        } catch {
            setAuthError("Could not reach console server.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadState();
    }, [loadState]);

    async function handleSignIn() {
        setSigningIn(true);
        setAuthError(null);
        try {
            if (!address) {
                await connect();
            }
            const nonceRes = await fetch("/api/auth/nonce", { method: "POST" });
            const { nonce, message } = (await nonceRes.json()) as {
                nonce: string;
                message: string;
            };
            const signed = await signText(message);
            const verifyRes = await fetch("/api/auth/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    address: signed.address,
                    publicKey: signed.publicKey,
                    signature: signed.signature,
                    nonce,
                }),
            });
            const body = (await verifyRes.json()) as { error?: string };
            if (!verifyRes.ok) {
                setAuthError(body.error ?? "Sign-in failed.");
                return;
            }
            await loadState();
        } catch (err) {
            setAuthError(err instanceof Error ? err.message : "Sign-in cancelled or failed.");
        } finally {
            setSigningIn(false);
        }
    }

    async function handleSignOut() {
        await fetch("/api/auth/logout", { method: "POST" });
        setState(null);
    }

    if (loading && !state) {
        return (
            <section className="card">
                <h1 className="text-xl font-semibold text-fg">Genuary 2027 Console</h1>
                <p className="mt-2 text-sm text-dim">Loading session…</p>
            </section>
        );
    }

    if (!state) {
        return (
            <section className="card mx-auto max-w-lg space-y-4">
                <h1 className="text-xl font-semibold tracking-tight text-fg">
                    Genuary 2027 Console
                </h1>
                <p className="text-sm leading-relaxed text-dim">
                    Sign in with your Tezos wallet. Admins have full access; jurors open the Ballot
                    screen.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                    <button
                        type="button"
                        disabled={signingIn}
                        onClick={() => void handleSignIn()}
                        className="btn btn-go"
                    >
                        {signingIn ? "Waiting for signature…" : "Sign in with wallet"}
                    </button>
                </div>
                {authError && (
                    <p role="alert" className="text-sm font-medium text-bad">
                        {authError}
                    </p>
                )}
            </section>
        );
    }

    const isJurorOnly = state.session.role === "juror";

    return (
        <div className="space-y-6">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-fg">
                        Genuary 2027 Console
                    </h1>
                    <p className="mt-0.5 font-mono text-xs text-dim">
                        Signed in as {state.session.address} ({state.session.role})
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void loadState()} className="btn text-xs">
                        Refresh
                    </button>
                    <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="btn text-xs"
                    >
                        Sign out
                    </button>
                </div>
            </header>

            {isJurorOnly ? (
                <BallotScreen state={state} onRefresh={loadState} />
            ) : (
                <>
                    <nav aria-label="Genuary console screens" className="flex flex-wrap gap-1.5">
                        {ADMIN_TABS.map((t) => {
                            const active = tab === t.id;
                            return (
                                <button
                                    key={t.id}
                                    type="button"
                                    aria-current={active ? "page" : undefined}
                                    onClick={() => setTab(t.id)}
                                    className={`btn text-xs ${active ? "btn-go" : ""}`}
                                >
                                    {t.label}
                                </button>
                            );
                        })}
                    </nav>

                    <div>
                        {tab === "today" && <TodayScreen state={state} />}
                        {tab === "free-entries" && (
                            <FreeEntriesScreen state={state} onRefresh={loadState} />
                        )}
                        {tab === "draw" && <DrawAuditScreen state={state} onRefresh={loadState} />}
                        {tab === "ballot" && <BallotScreen state={state} onRefresh={loadState} />}
                        {tab === "tally" && <TallyScreen state={state} onRefresh={loadState} />}
                        {tab === "payouts" && <PayoutsScreen state={state} onRefresh={loadState} />}
                        {tab === "cup" && (
                            <CupScreen
                                state={state}
                                onRefresh={loadState}
                                onOpenPayouts={() => setTab("payouts")}
                            />
                        )}
                        {tab === "blocklist" && (
                            <BlocklistScreen state={state} onRefresh={loadState} />
                        )}
                        {tab === "ineligible" && (
                            <IneligibleScreen state={state} onRefresh={loadState} />
                        )}
                        {tab === "prompts" && <PromptsScreen state={state} onRefresh={loadState} />}
                        {tab === "jurors" && <JurorsScreen state={state} onRefresh={loadState} />}
                        {tab === "audit" && <AuditLogScreen state={state} />}
                    </div>
                </>
            )}
        </div>
    );
}
