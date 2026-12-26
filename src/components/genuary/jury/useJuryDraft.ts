"use client";

import { useCallback, useEffect, useState } from "react";
import { NETWORK } from "@/lib/config";
import type { GenuaryAwardId } from "@/lib/genuary";

/** The pieces in 1st, 2nd and 3rd, by address. Null for an empty place. */
export type Slots = readonly [string | null, string | null, string | null];

/** Picks a juror has made and not signed yet. */
export interface Draft {
    readonly slots: Slots;
    readonly conflicts: readonly string[];
    /** The signed vote these started from. A newer one, from another device, takes their place. */
    readonly base: string | null;
}

interface Notes {
    readonly watched: readonly string[];
    readonly drafts: Partial<Record<GenuaryAwardId, Draft>>;
}

const EMPTY: Notes = { watched: [], drafts: {} };

function readNotes(key: string): Notes {
    try {
        const raw = localStorage.getItem(key);
        return raw ? { ...EMPTY, ...(JSON.parse(raw) as Partial<Notes>) } : EMPTY;
    } catch {
        return EMPTY;
    }
}

/**
 * What a juror has watched and picked so far. It takes days to get through a
 * week, so it is kept on their own device until they sign.
 */
export function useJuryDraft(juror: string) {
    const key = `aleatory:jury:${NETWORK}:${juror}`;
    const [notes, setNotes] = useState(() => readNotes(key));

    useEffect(() => {
        try {
            localStorage.setItem(key, JSON.stringify(notes));
        } catch {
            /* storage blocked, so the draft lasts as long as the page */
        }
    }, [key, notes]);

    const markWatched = useCallback((address: string) => {
        setNotes((n) =>
            n.watched.includes(address) ? n : { ...n, watched: [...n.watched, address] },
        );
    }, []);

    const setDraft = useCallback((award: GenuaryAwardId, draft: Draft | undefined) => {
        setNotes((n) => ({ ...n, drafts: { ...n.drafts, [award]: draft } }));
    }, []);

    return { ...notes, markWatched, setDraft };
}
