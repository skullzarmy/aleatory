"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDeps } from "@/components/useDeps";
import { detectParams } from "@/lib/detect";
import { checkDraftDetails, saveDraft, type Draft } from "@/lib/draft";
import { randomPreviewSeed } from "@/lib/preview-seed";
import { getKind } from "@/lib/runtimes";

export interface UseStudioWorkspaceOptions {
    /** Persist autosaves to IndexedDB. Enabled for Studio and Bridge spans 5 to 8. */
    persist?: boolean;
    /** Debounce window for IndexedDB autosaves in milliseconds. */
    autosaveMs?: number;
}

/**
 * Shared draft editing state for Studio Workspace and Bridge span pages.
 */
export function useStudioWorkspace(initial: Draft, options: UseStudioWorkspaceOptions = {}) {
    const { persist = true, autosaveMs = 600 } = options;
    const [draft, setDraft] = useState<Draft>(initial);
    const [values, setValues] = useState<Record<string, unknown>>({});
    const [saved, setSaved] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const { deps, ready: depsReady, error: depsError } = useDeps(draft.html);
    const kind = useMemo(() => getKind(draft.kindId), [draft.kindId]);
    const detailsStatus = useMemo(() => checkDraftDetails(draft), [draft]);
    const params = useMemo(() => detectParams(draft.html)?.params ?? [], [draft.html]);

    const firstMount = useRef(true);
    useEffect(() => {
        if (!persist) return;
        if (firstMount.current) {
            firstMount.current = false;
            return;
        }
        setSaved(false);
        const timer = setTimeout(() => {
            void saveDraft(draft)
                .then(() => setSaved(true))
                .catch(() => setSaved(false));
        }, autosaveMs);
        return () => clearTimeout(timer);
    }, [draft, persist, autosaveMs]);

    const update = useCallback((patch: Partial<Draft>) => {
        setDraft((current) => ({ ...current, ...patch }));
    }, []);

    const setHtml = useCallback(
        (html: string) => {
            setError(null);
            update({ html });
        },
        [update],
    );

    const rollSeed = useCallback(() => {
        const next = randomPreviewSeed();
        update({ seed: next });
        return next;
    }, [update]);

    const persistNow = useCallback(
        async (patch?: Partial<Draft>) => {
            const next = patch ? { ...draft, ...patch } : draft;
            if (patch) setDraft(next);
            if (persist) {
                await saveDraft(next);
                setSaved(true);
            }
            return next;
        },
        [draft, persist],
    );

    return {
        draft,
        setDraft,
        update,
        setHtml,
        rollSeed,
        persistNow,
        values,
        setValues,
        saved,
        error,
        setError,
        params,
        deps,
        depsReady,
        depsError,
        kind,
        detailsStatus,
    };
}
