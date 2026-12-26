"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useLive } from "@/components/LiveRefresh";
import { useWallet } from "@/context/WalletContext";
import type { JuryDesk } from "@/lib/genuary-jury-desk";
import { fetchCall } from "./JurorLine";
import { JuryBallot } from "./JuryBallot";
import { PRIMARY } from "../style";

type Door =
    | { readonly state: "checking" }
    /** Not a jury wallet, as far as this page says. */
    | { readonly state: "closed" }
    /** A jury wallet that has yet to sign in. */
    | { readonly state: "sign" }
    | { readonly state: "failed" }
    | { readonly state: "in"; readonly desk: JuryDesk };

/** Seconds between looks for new pieces. */
const LOOK_SECONDS = 120;

/** The jury's page: who may come in, and then the ballot. */
export function JuryRoom() {
    const { address, restoring, connecting, connect, disconnect, signMessage } = useWallet();
    const [door, setDoor] = useState<Door>({ state: "checking" });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const look = useCallback(async (wallet: string): Promise<Door> => {
        try {
            const res = await fetch("/api/genuary/jury");
            if (res.ok) {
                const desk = (await res.json()) as JuryDesk;
                if (desk.juror === wallet) return { state: "in", desk };
                // Somebody else's session on this device ends when their wallet leaves.
                await fetch("/api/genuary/jury/session", { method: "DELETE" });
            } else if (res.status !== 401) {
                return { state: "failed" };
            }
            return { state: (await fetchCall(wallet)) ? "sign" : "closed" };
        } catch {
            return { state: "failed" };
        }
    }, []);

    useEffect(() => {
        setError(null);
        if (restoring) return;
        if (!address) {
            setDoor({ state: "closed" });
            return;
        }
        let live = true;
        setDoor({ state: "checking" });
        void look(address).then((next) => {
            if (live) setDoor(next);
        });
        return () => {
            live = false;
        };
    }, [address, restoring, look]);

    /** Reads the desk again. A failed read leaves what is on screen alone. */
    const refresh = useCallback(async () => {
        if (!address) return;
        const next = await look(address);
        setDoor((now) => {
            if (now.state === "in" && (next.state === "failed" || now.desk.juror !== address)) {
                return now;
            }
            return next;
        });
    }, [address, look]);
    useLive(() => {
        if (door.state === "in" || door.state === "failed") void refresh();
    }, LOOK_SECONDS);

    async function open() {
        setBusy(true);
        setError(null);
        try {
            const asked = await fetch("/api/genuary/jury/session");
            const { nonce, message, error: said } = await asked.json();
            if (!asked.ok) throw new Error(said);
            const {
                address: wallet,
                publicKey,
                signature,
            } = await signMessage(message).catch(() => {
                throw new Error("Nothing was signed. Press the button to try again.");
            });
            const res = await fetch("/api/genuary/jury/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ wallet, nonce, publicKey, signature }),
            });
            if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error);
            setDoor(await look(wallet));
        } catch (e) {
            const said = e instanceof Error && !(e instanceof TypeError) ? e.message : "";
            setError(said || "Something went wrong. Try again.");
        } finally {
            setBusy(false);
        }
    }

    if (door.state === "in") {
        return <JuryBallot key={door.desk.juror} desk={door.desk} onRefresh={refresh} />;
    }
    if (door.state === "checking") {
        return <Entrance line="Opening the jury room" />;
    }
    if (door.state === "failed") {
        return (
            <Entrance line="Tezos is running slow. Try again in a minute.">
                <button type="button" onClick={() => void refresh()} className={PRIMARY}>
                    Try again
                </button>
            </Entrance>
        );
    }
    if (door.state === "sign") {
        return (
            <Entrance
                line="Sign once with your wallet to open your ballot. It's free."
                error={error}
            >
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void open()}
                    className={PRIMARY}
                >
                    {busy ? "Check your wallet" : "Open my ballot"}
                </button>
            </Entrance>
        );
    }
    return (
        <Entrance line="This page is for the Genuary jury. Connect your jury wallet to vote.">
            <button
                type="button"
                disabled={connecting}
                onClick={() => void (address ? disconnect().then(connect) : connect())}
                className={PRIMARY}
            >
                {address ? "Connect another wallet" : "Connect wallet"}
            </button>
        </Entrance>
    );
}

function Entrance({
    line,
    error,
    children,
}: {
    line: string;
    error?: string | null;
    children?: ReactNode;
}) {
    return (
        <div className="mx-auto flex min-h-[50vh] max-w-xl flex-col justify-center gap-5 px-4 py-14">
            <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                Genuary jury
            </h1>
            <p role="status" className="text-pretty text-base text-muted-foreground sm:text-lg">
                {line}
            </p>
            {children && <div>{children}</div>}
            {error && (
                <p role="alert" className="text-base font-medium text-genuary">
                    {error}
                </p>
            )}
        </div>
    );
}
