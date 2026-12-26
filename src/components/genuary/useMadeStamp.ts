"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { CardNews } from "@/lib/genuary-stamp-progress";
import { checkCard } from "./checkCard";

/** A generator on its way to its artist's card, kept so a reload or another tab goes on asking. */
interface Following {
    readonly wallet: string;
    /** The generator, or the operation that deploys it. */
    readonly published: string;
    readonly at: number;
}

/** The Made stamp that following a publish has come to. */
export interface MadeStamp {
    readonly wallet: string;
    /** Null while the chain's indexer has yet to see the generator. */
    readonly landed: {
        readonly generator: string;
        readonly day: number;
        readonly news: CardNews;
    } | null;
}

const KEY = "aleatory:genuary-published";
const WAIT_MS = 5_000;
/** An operation this old was dropped, or its generator was never sealed. */
const GIVE_UP_MS = 600_000;

let shown: MadeStamp | null = null;
let following: string | null = null;
const readers = new Set<() => void>();

function show(next: MadeStamp | null) {
    shown = next;
    for (const reread of readers) reread();
}

function subscribe(reread: () => void) {
    readers.add(reread);
    return () => {
        readers.delete(reread);
    };
}

function stored(): Following | null {
    try {
        const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Following | null;
        return saved && Date.now() - saved.at < GIVE_UP_MS ? saved : null;
    } catch {
        return null;
    }
}

function forget({ published }: Following) {
    try {
        if (stored()?.published === published) window.localStorage.removeItem(KEY);
    } catch {
        // Storage is off, so nothing was kept.
    }
}

async function ask(item: Following) {
    const { wallet, published, at } = item;
    const news = await checkCard(wallet);
    // A newer publish has taken over.
    if (following !== published) return;
    const found = news?.published.find(
        (p) => p.generator === published || p.operation === published,
    );
    if (news && found) {
        forget(item);
        const { generator, day } = found;
        // A second piece for one day is on the card's day already, and earns nothing new.
        show(day === null ? null : { wallet, landed: { generator, day, news } });
    } else if (Date.now() - at < GIVE_UP_MS) {
        // Outside the event there is no card to wait for.
        if (news?.live && !shown) show({ wallet, landed: null });
        window.setTimeout(() => void ask(item), WAIT_MS);
    } else {
        forget(item);
        show(null);
    }
}

function follow(item: Following | null) {
    if (!item || item.published === following) return;
    following = item.published;
    show(null);
    void ask(item);
}

/** Follows a Genuary entry that was just published until its stamp is on `wallet`'s card. */
export function followPublish(wallet: string, published: string) {
    const item = { wallet, published, at: Date.now() };
    try {
        window.localStorage.setItem(KEY, JSON.stringify(item));
    } catch {
        // This tab goes on asking without it.
    }
    follow(item);
}

/** The stamp `wallet` is waiting for or has just earned, by publishing from this browser. */
export function useMadeStamp(wallet: string | null): MadeStamp | null {
    const made = useSyncExternalStore(
        subscribe,
        () => shown,
        () => null,
    );
    useEffect(() => {
        const resume = () => follow(stored());
        const onStorage = (e: StorageEvent) => {
            if (e.key === KEY) resume();
        };
        resume();
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);
    return made && made.wallet === wallet ? made : null;
}
