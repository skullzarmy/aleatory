"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { deleteDraft, listDrafts, type Draft } from "@/lib/draft";
import { getKind } from "@/lib/runtimes";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
    DialogClose,
} from "@/components/ui/dialog";

// Drafts live only in this browser's IndexedDB. No account, no server copy.
export function DraftList() {
    const [drafts, setDrafts] = useState<Draft[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState<Draft | null>(null);

    useEffect(() => {
        void listDrafts()
            .then(setDrafts)
            .catch(() => setDrafts([]));
    }, []);

    async function remove(draft: Draft) {
        setPending(null);
        setError(null);
        const name = draft.name || "Untitled";
        try {
            await deleteDraft(draft.id);
            setDrafts((d) => (d ?? []).filter((x) => x.id !== draft.id));
        } catch {
            setError(
                `"${name}" could not be deleted. Another tab may be holding the draft store open.`,
            );
        }
    }

    if (drafts === null) {
        return <p className="text-sm text-muted-foreground">Loading…</p>;
    }

    if (drafts.length === 0) {
        return (
            <div className="rounded-lg border border-dashed border-border px-6 py-12 text-center">
                <p className="text-sm text-muted-foreground">
                    Nothing open. Start from a template, a file, or a blank page.
                </p>
                <Link
                    href="/studio/new"
                    className="mt-4 inline-block rounded-md bg-alea-600 px-4 py-2 text-sm font-medium text-white hover:bg-alea-700"
                >
                    New generator
                </Link>
                <p className="mt-4 text-xs text-muted-foreground">
                    New to generative art?{" "}
                    <Link
                        href="/bridge"
                        className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                    >
                        Take the Bridge.
                    </Link>
                </p>
            </div>
        );
    }

    return (
        <>
            {error && (
                <p className="mb-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
                    {error}
                </p>
            )}
            <ul className="divide-y divide-border rounded-lg border border-border">
                {drafts.map((d) => (
                    <li key={d.id} className="flex items-center gap-4 px-4 py-3">
                        <Link href={`/studio/${d.id}`} className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                                {d.name || "Untitled"}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                                {getKind(d.kindId).label}
                                {" · "}
                                {new Intl.NumberFormat().format(
                                    new TextEncoder().encode(d.html).length,
                                )}{" "}
                                bytes
                                {" · "}
                                edited {relative(d.updatedAt)}
                            </span>
                        </Link>
                        <button
                            type="button"
                            onClick={() => setPending(d)}
                            aria-label={`Delete ${d.name || "Untitled"}`}
                            className="rounded p-2 text-muted-foreground hover:bg-accent hover:text-destructive"
                        >
                            <Trash2 size={15} aria-hidden />
                        </button>
                    </li>
                ))}
            </ul>

            <Dialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Delete "{pending?.name || "Untitled"}"?</DialogTitle>
                        <DialogDescription>
                            It is only in this browser, so this cannot be undone.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogFooter>
                        <DialogClose className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent">
                            Cancel
                        </DialogClose>
                        <button
                            type="button"
                            onClick={() => pending && void remove(pending)}
                            className="rounded-md bg-destructive px-3 py-1.5 text-sm font-medium text-destructive-foreground hover:bg-destructive/90"
                        >
                            Delete
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}

function relative(at: number): string {
    const seconds = Math.round((Date.now() - at) / 1000);
    if (seconds < 60) return "just now";
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
}
