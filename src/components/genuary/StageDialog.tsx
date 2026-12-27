"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, type ComponentProps, type ReactNode, type RefObject } from "react";

/** Keeps the screen on while the show runs, where the browser allows it. */
export function useWakeLock() {
    useEffect(() => {
        let lock: WakeLockSentinel | null = null;
        let done = false;
        async function hold() {
            if (document.hidden || !("wakeLock" in navigator)) return;
            try {
                lock = await navigator.wakeLock.request("screen");
                if (done) void lock.release();
            } catch {
                /* refused on low battery, and the show goes on */
            }
        }
        void hold();
        // The browser drops the lock whenever the tab is hidden.
        const onVisibility = () => void hold();
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            done = true;
            document.removeEventListener("visibilitychange", onVisibility);
            void lock?.release().catch(() => {});
        };
    }, []);
}

export function Control({
    label,
    children,
    ...props
}: { label: string } & ComponentProps<"button">) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white aria-pressed:bg-white aria-pressed:text-black"
            {...props}
        >
            {children}
        </button>
    );
}

/** A black stage over the whole window, inside a dialog root. Focus goes to the stage and back to what opened it. */
export function StageDialog({
    title,
    description,
    stageRef,
    opener,
    children,
}: {
    title: string;
    description: string;
    stageRef: RefObject<HTMLElement | null>;
    opener: RefObject<HTMLElement | null>;
    children: ReactNode;
}) {
    return (
        <DialogPrimitive.Portal>
            {/* Holds the page still behind the show. */}
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black" />
            <DialogPrimitive.Content
                // A control holding focus keeps the controls up, so the stage takes it.
                onOpenAutoFocus={(e) => {
                    e.preventDefault();
                    stageRef.current?.focus();
                }}
                onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    opener.current?.focus();
                }}
                // Escape leaves full screen first, and the stage on the next press.
                onEscapeKeyDown={(e) => {
                    if (!document.fullscreenElement) return;
                    e.preventDefault();
                    void document.exitFullscreen().catch(() => {});
                }}
                className="fixed inset-0 z-50 bg-black focus:outline-none"
            >
                <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
                <DialogPrimitive.Description className="sr-only">
                    {description}
                </DialogPrimitive.Description>
                {children}
            </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
    );
}
