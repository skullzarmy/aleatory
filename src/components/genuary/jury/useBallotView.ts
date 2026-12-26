"use client";

import { useDeferredValue, useMemo, useState } from "react";
import type { GenuaryAwardSchedule } from "@/lib/genuary";
import type { JuryPiece } from "@/lib/genuary-jury-desk";
import {
    cleared,
    daysOf,
    EVERYTHING,
    searchText,
    viewPieces,
    type FilterId,
    type View,
} from "@/lib/genuary-jury-list";

export interface Filter {
    readonly id: FilterId;
    readonly label: string;
    readonly count: number;
}

/** What the juror has done with the pieces, which is what most filters go by. */
interface Marks {
    readonly watched: ReadonlySet<string>;
    readonly saved: ReadonlySet<string>;
    readonly picked: ReadonlySet<string>;
    readonly out: ReadonlySet<string>;
    readonly weekWon: Readonly<Record<string, string>>;
}

const NONE: ReadonlySet<string> = new Set();

/** The pieces a ballot has on show, and what changes them. A pick is never among the things it changes. */
export function useBallotView(
    pieces: readonly JuryPiece[],
    award: GenuaryAwardSchedule,
    awards: readonly GenuaryAwardSchedule[],
    marks: Marks,
) {
    const [view, setView] = useState<View>(EVERYTHING);
    /**
     * What a filter had when it was pressed stays on show until it is pressed
     * again. Otherwise watching a piece takes it out of "Not watched yet" from
     * under the juror.
     */
    const [held, setHeld] = useState(NONE);

    const tests = useMemo(() => {
        const { watched, saved, picked, out, weekWon } = marks;
        const list: { id: FilterId; label: string; test: (p: JuryPiece) => boolean }[] = [
            { id: "all", label: "All", test: () => true },
            { id: "unwatched", label: "Not watched yet", test: (p) => !watched.has(p.address) },
            { id: "saved", label: "Saved", test: (p) => saved.has(p.address) },
            { id: "picks", label: "My picks", test: (p) => picked.has(p.address) },
            { id: "out", label: "Sitting out", test: (p) => out.has(p.address) },
        ];
        if (award.id === "grand") {
            list.push({
                id: "winners",
                label: "Weekly winners",
                test: (p) => !!weekWon[p.address],
            });
            for (const { id, label, startDay, endDay } of awards) {
                if (id === "grand") continue;
                list.push({ id, label, test: (p) => p.day >= startDay && p.day <= endDay });
            }
        }
        return list;
    }, [marks, award.id, awards]);

    const filters = useMemo(
        (): Filter[] =>
            tests.map(({ id, label, test }) => ({ id, label, count: pieces.filter(test).length })),
        [tests, pieces],
    );
    const text = useMemo(() => new Map(pieces.map((p) => [p.address, searchText(p)])), [pieces]);
    const days = useMemo(() => daysOf(pieces), [pieces]);

    // Typing stays quick while hundreds of cards catch up behind it.
    const settled = useDeferredValue(view);
    const shown = useMemo(() => {
        const { test } = tests.find((t) => t.id === settled.filter) ?? tests[0];
        return viewPieces(
            pieces,
            settled,
            (p) => test(p) || held.has(p.address),
            (p) => text.get(p.address) ?? "",
        );
    }, [pieces, settled, tests, held, text]);

    return {
        view,
        settled,
        filters,
        days,
        shown,
        change: (next: Partial<View>) => {
            if (next.filter) {
                const { test } = tests.find((t) => t.id === next.filter) ?? tests[0];
                setHeld(new Set(pieces.filter(test).map((p) => p.address)));
            }
            setView((now) => ({ ...now, ...next }));
        },
        clear: () => {
            setHeld(NONE);
            setView(cleared);
        },
    };
}
