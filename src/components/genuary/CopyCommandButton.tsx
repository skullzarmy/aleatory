"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyCommandButton({ command }: { command: string }) {
    const [copied, setCopied] = useState(false);

    async function handleCopy() {
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1800);
        } catch {
            // Clipboard unavailable.
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-xs text-foreground">
                {command}
            </code>
            <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent"
            >
                {copied ? (
                    <>
                        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        Copied
                    </>
                ) : (
                    <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy command
                    </>
                )}
            </button>
            <span className="sr-only" aria-live="polite">
                {copied ? "Command copied to clipboard." : ""}
            </span>
        </div>
    );
}
