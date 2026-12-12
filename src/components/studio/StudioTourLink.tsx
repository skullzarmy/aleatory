"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { listDrafts, newDraft, saveDraft } from "@/lib/draft";
import { packageFromHtml } from "@/lib/project";
import { templateFor, templateParamsFor } from "@/lib/templates";

const VANILLA_KIND_ID = 1;

export function StudioTourLink() {
    const router = useRouter();
    const [opening, setOpening] = useState(false);

    async function handleOpenTour() {
        if (opening) return;
        setOpening(true);
        try {
            const drafts = await listDrafts();
            if (drafts.length > 0) {
                router.push(`/studio/${drafts[0].id}?tour=studio`);
                return;
            }
            const draft = newDraft(
                "Tour sketch",
                VANILLA_KIND_ID,
                packageFromHtml(templateFor(VANILLA_KIND_ID)),
                templateParamsFor(VANILLA_KIND_ID),
            );
            await saveDraft(draft);
            router.push(`/studio/${draft.id}?tour=studio`);
        } catch {
            setOpening(false);
        }
    }

    return (
        <button
            type="button"
            disabled={opening}
            onClick={() => void handleOpenTour()}
            className="inline-flex min-h-[28px] items-center text-sm font-medium text-alea-700 underline underline-offset-4 hover:text-alea-600 disabled:opacity-60 dark:text-alea-300 dark:hover:text-alea-200 coarse-touch-target"
        >
            {opening ? "Opening tour…" : "Take the Studio tour"}
        </button>
    );
}
