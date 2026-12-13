"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Accessible native modal confirmation dialog using `<dialog>` and `showModal()`.
 * Browser manages inert backdrop, focus trap, Escape dismissal, and focus return.
 * Focus starts on Cancel (the safe action).
 */
export function ConfirmDialog({
    open,
    title,
    message,
    confirmLabel,
    cancelLabel = "Cancel",
    busy = false,
    confirmDisabled = false,
    children,
    onConfirm,
    onCancel,
}: {
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
    busy?: boolean;
    confirmDisabled?: boolean;
    children?: ReactNode;
    onConfirm: () => void | Promise<void>;
    onCancel: () => void;
}) {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        const el = dialogRef.current;
        if (!el) return;
        if (open && !el.open) {
            el.showModal();
        } else if (!open && el.open) {
            el.close();
        }
    }, [open]);

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            onClose={() => {
                const el = dialogRef.current;
                if (el) el.returnValue = "";
                if (open) onCancel();
            }}
            className="m-auto w-[min(92vw,28rem)] rounded-xl border border-line bg-base p-6 text-fg shadow-2xl"
        >
            <h1 id={titleId} className="text-lg font-semibold tracking-tight text-fg">
                {title}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-dim">{message}</p>
            {children ? <div className="mt-4">{children}</div> : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
                <button type="button" autoFocus disabled={busy} onClick={onCancel} className="btn">
                    {cancelLabel}
                </button>
                <button
                    type="button"
                    disabled={busy || confirmDisabled}
                    onClick={() => void onConfirm()}
                    className="btn btn-go"
                >
                    {busy ? "Working…" : confirmLabel}
                </button>
            </div>
        </dialog>
    );
}
