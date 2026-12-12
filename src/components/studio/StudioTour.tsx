"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Compass, X } from "lucide-react";
import { STUDIO_TOUR_STEPS, type StudioTourStep } from "@/lib/studio-tour";

export function BridgeStudioBar({
    tourActive,
    onResumeTour,
}: {
    tourActive: boolean;
    onResumeTour: () => void;
}) {
    return (
        <div
            role="region"
            aria-label="The Bridge navigation"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-alea-600/30 bg-alea-100/80 px-4 py-2 text-xs text-foreground dark:bg-alea-900/50"
        >
            <div className="flex items-center gap-3">
                <span className="font-semibold text-alea-800 dark:text-alea-200">
                    The Bridge · Step 7 of 8
                </span>
                {!tourActive && (
                    <button
                        type="button"
                        onClick={onResumeTour}
                        className="font-medium text-foreground underline underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
                    >
                        Resume tour
                    </button>
                )}
            </div>
            <Link
                href="/bridge/7"
                className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:text-alea-700 dark:hover:text-alea-300"
            >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to the Bridge</span>
            </Link>
        </div>
    );
}

export function StudioTourBanner({
    onStartTour,
    onDismiss,
}: {
    onStartTour: () => void;
    onDismiss: () => void;
}) {
    return (
        <div
            role="region"
            aria-label="Studio tour offer"
            data-studio-tour-banner="1"
            className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-alea-600/30 bg-alea-100/70 px-4 py-2 text-xs text-foreground dark:bg-alea-900/40"
        >
            <div className="flex flex-wrap items-center gap-2">
                <Compass
                    className="h-4 w-4 shrink-0 text-alea-700 dark:text-alea-300"
                    aria-hidden="true"
                />
                <span className="font-medium text-foreground">
                    New to Studio? Take a one-minute tour.
                </span>
            </div>
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    onClick={onStartTour}
                    className="inline-flex min-h-[32px] items-center rounded-md bg-alea-600 px-3 py-1 text-xs font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                >
                    Take the tour
                </button>
                <button
                    type="button"
                    onClick={onDismiss}
                    className="inline-flex min-h-[32px] items-center rounded-md border border-border bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-accent coarse-touch-target"
                >
                    No thanks
                </button>
                <button
                    type="button"
                    onClick={onDismiss}
                    aria-label="Dismiss tour offer"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground coarse-touch-target"
                >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}

export function StudioTour({
    stepIndex,
    onBack,
    onNext,
    onFinish,
    onEnd,
}: {
    stepIndex: number;
    onBack: () => void;
    onNext: () => void;
    onFinish: () => void;
    onEnd: () => void;
}) {
    const calloutRef = useRef<HTMLDivElement>(null);
    const total = STUDIO_TOUR_STEPS.length;
    const step: StudioTourStep = STUDIO_TOUR_STEPS[stepIndex] ?? STUDIO_TOUR_STEPS[0];
    const isFirst = stepIndex === 0;
    const isLast = stepIndex === total - 1;

    useEffect(() => {
        calloutRef.current?.focus();
    }, [stepIndex]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                onEnd();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [onEnd]);

    return (
        <div
            ref={calloutRef}
            role="region"
            aria-label={`Studio tour, step ${stepIndex + 1} of ${total}: ${step.title}`}
            tabIndex={-1}
            data-studio-tour-callout={step.id}
            data-bridge-tour-callout={step.id}
            className="fixed inset-x-3 bottom-3 z-40 rounded-xl border-2 border-alea-600 bg-background p-4 shadow-xl focus:outline-none focus:ring-2 focus:ring-alea-600 lg:inset-x-auto lg:bottom-5 lg:right-5 lg:w-[26rem]"
        >
            <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                    <p className="font-mono text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                        Studio tour · {stepIndex + 1} of {total}
                    </p>
                    <h2 className="text-base font-bold text-foreground">{step.title}</h2>
                </div>
                <button
                    type="button"
                    onClick={onEnd}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground coarse-touch-target"
                >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>End tour</span>
                </button>
            </div>

            <p className="mt-2 text-sm leading-relaxed text-foreground">{step.body}</p>

            <div className="mt-4 flex items-center justify-between gap-2">
                <button
                    type="button"
                    disabled={isFirst}
                    onClick={onBack}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border bg-card-background px-3.5 py-2 text-xs font-medium text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 coarse-touch-target"
                >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Back</span>
                </button>

                {isLast ? (
                    <button
                        type="button"
                        onClick={onFinish}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-alea-600 px-4 py-2 text-xs font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                    >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Finish tour</span>
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={onNext}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md bg-alea-600 px-4 py-2 text-xs font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                    >
                        <span>Next</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                )}
            </div>
        </div>
    );
}
