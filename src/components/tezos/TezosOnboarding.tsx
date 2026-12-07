"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Wallet } from "lucide-react";
import { useWallet } from "@/context/WalletContext";
import { rpcUrl } from "@/lib/config";
import { COST_PER_BYTE } from "@/lib/plan";
import {
    TEZOS_GUIDE,
    TEZOS_SAMPLE_SKETCH_BYTES,
    TEZOS_WALLETS,
    estimatePublishTez,
    type TezosPathId,
} from "@/lib/tezos";
import { shortAddress } from "@/lib/utils";

/**
 * Interactive path selector and 5-step onboarding flow.
 * Every step and link stays fully visible and navigable even without JavaScript.
 */
export function TezosOnboarding() {
    const { address, connecting, error, connect } = useWallet();
    const [path, setPath] = useState<TezosPathId>("create");
    const [costPerByte, setCostPerByte] = useState<number>(COST_PER_BYTE);

    // Refresh live `cost_per_byte` from chain RPC, matching Studio's Cost component.
    useEffect(() => {
        let cancelled = false;
        void fetch(`${rpcUrl()}/chains/main/blocks/head/context/constants`)
            .then((r) => (r.ok ? r.json() : null))
            .then((c: { cost_per_byte?: string } | null) => {
                const parsed = Number(c?.cost_per_byte);
                if (!cancelled && Number.isFinite(parsed) && parsed > 0) {
                    setCostPerByte(parsed);
                }
            })
            .catch(() => {
                // Keep baseline constant from src/lib/plan.ts on offline/RPC error.
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const publish5Kb = estimatePublishTez(TEZOS_SAMPLE_SKETCH_BYTES.small, costPerByte);
    const publish20Kb = estimatePublishTez(TEZOS_SAMPLE_SKETCH_BYTES.medium, costPerByte);

    return (
        <>
            {/* Pick your path */}
            <section
                aria-labelledby="tezos-path-heading"
                className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
            >
                <div className="max-w-2xl">
                    <h2
                        id="tezos-path-heading"
                        className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                    >
                        {TEZOS_GUIDE.paths.heading}
                    </h2>
                    <p className="mt-2 text-sm text-muted-foreground sm:text-base">
                        {TEZOS_GUIDE.paths.subheading}
                    </p>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {TEZOS_GUIDE.paths.options.map((opt) => {
                        const selected = path === opt.id;
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                aria-pressed={selected}
                                onClick={() => setPath(opt.id)}
                                className={`flex flex-col justify-between rounded-xl border p-6 text-left transition-colors ${
                                    selected
                                        ? "border-alea-600 bg-card-background ring-1 ring-alea-600"
                                        : "border-border bg-card-background/80 hover:border-alea-600/60"
                                }`}
                            >
                                <div>
                                    <div className="flex items-center justify-between gap-3">
                                        <span className="text-lg font-semibold text-foreground">
                                            {opt.label}
                                        </span>
                                        <span
                                            className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${
                                                selected
                                                    ? "bg-alea-600 text-white"
                                                    : "bg-muted text-muted-foreground"
                                            }`}
                                        >
                                            {selected ? "Selected" : "Choose"}
                                        </span>
                                    </div>
                                    <p className="mt-3 font-mono text-xs font-medium text-alea-700 dark:text-alea-300 sm:text-sm">
                                        {opt.steps}
                                    </p>
                                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                        {opt.summary}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </section>

            {/* Five numbered steps */}
            <div className="mx-auto max-w-7xl space-y-10 px-4 pt-14 sm:pt-16">
                {/* Step 1: Get a wallet */}
                <section id="step-1" aria-labelledby="tezos-step-1-heading">
                    <StepHeader
                        number={TEZOS_GUIDE.steps.step1.number}
                        id="tezos-step-1-heading"
                        title={TEZOS_GUIDE.steps.step1.title}
                        intro={TEZOS_GUIDE.steps.step1.intro}
                    />
                    <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {TEZOS_WALLETS.map((w) => (
                            <li
                                key={w.id}
                                className="flex flex-col justify-between rounded-xl border border-border bg-card-background p-6"
                            >
                                <div>
                                    <p className="font-mono text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                        {w.kind}
                                    </p>
                                    <h3 className="mt-2 text-lg font-semibold text-foreground">
                                        {w.name}
                                    </h3>
                                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                                        {w.summary}
                                    </p>
                                </div>
                                <a
                                    href={w.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-5 inline-flex min-h-[40px] items-center justify-between gap-2 rounded-md border border-border px-3.5 py-2 font-mono text-xs font-medium text-foreground transition-colors hover:border-alea-600 hover:text-alea-700 dark:hover:text-alea-300"
                                >
                                    <span>{w.domain}</span>
                                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </section>

                {/* Step 2: Protect it */}
                <section id="step-2" aria-labelledby="tezos-step-2-heading">
                    <StepHeader
                        number={TEZOS_GUIDE.steps.step2.number}
                        id="tezos-step-2-heading"
                        title={TEZOS_GUIDE.steps.step2.title}
                    />
                    <div className="mt-5 rounded-xl border-2 border-warning/50 bg-warning/10 p-6 sm:p-8">
                        <div className="flex items-start gap-4">
                            <AlertTriangle
                                className="mt-0.5 h-6 w-6 shrink-0 text-warning"
                                aria-hidden="true"
                            />
                            <div className="space-y-3 text-sm leading-relaxed text-foreground sm:text-base">
                                <p>{TEZOS_GUIDE.steps.step2.lead}</p>
                                <p className="font-semibold text-warning">
                                    {TEZOS_GUIDE.steps.step2.warning}
                                </p>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Step 3: Get some tez */}
                <section id="step-3" aria-labelledby="tezos-step-3-heading">
                    <StepHeader
                        number={TEZOS_GUIDE.steps.step3.number}
                        id="tezos-step-3-heading"
                        title={TEZOS_GUIDE.steps.step3.title}
                        intro={TEZOS_GUIDE.steps.step3.intro}
                    />

                    <div className="mt-5 rounded-xl border border-border bg-card-background p-6">
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                            {TEZOS_GUIDE.steps.step3.costsHeading}
                        </h3>

                        <dl className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                            <div
                                className={`rounded-lg border p-4 transition-colors ${
                                    path === "collect"
                                        ? "border-alea-600 bg-alea-100/50 dark:bg-alea-900/30"
                                        : "border-border/80 bg-background/50"
                                }`}
                            >
                                <dt className="text-xs font-medium text-muted-foreground">
                                    {TEZOS_GUIDE.steps.step3.mintLabel}
                                </dt>
                                <dd className="mt-2 font-mono text-xl font-bold text-foreground">
                                    {TEZOS_GUIDE.steps.step3.mintValue}
                                </dd>
                                <dd className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                    {TEZOS_GUIDE.steps.step3.mintNote}
                                </dd>
                            </div>

                            <div
                                className={`rounded-lg border p-4 transition-colors ${
                                    path === "create"
                                        ? "border-alea-600 bg-alea-100/50 dark:bg-alea-900/30"
                                        : "border-border/80 bg-background/50"
                                }`}
                            >
                                <dt className="text-xs font-medium text-muted-foreground">
                                    {TEZOS_GUIDE.steps.step3.publishSmallLabel}
                                </dt>
                                <dd className="mt-2 font-mono text-xl font-bold text-foreground">
                                    ~{publish5Kb} tez
                                </dd>
                                <dd className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                    {TEZOS_GUIDE.steps.step3.publishNote}
                                </dd>
                            </div>

                            <div
                                className={`rounded-lg border p-4 transition-colors ${
                                    path === "create"
                                        ? "border-alea-600 bg-alea-100/50 dark:bg-alea-900/30"
                                        : "border-border/80 bg-background/50"
                                }`}
                            >
                                <dt className="text-xs font-medium text-muted-foreground">
                                    {TEZOS_GUIDE.steps.step3.publishMediumLabel}
                                </dt>
                                <dd className="mt-2 font-mono text-xl font-bold text-foreground">
                                    ~{publish20Kb} tez
                                </dd>
                                <dd className="mt-2 text-xs leading-relaxed text-muted-foreground">
                                    Computed from chain storage ({costPerByte} mutez per byte).
                                </dd>
                            </div>
                        </dl>
                    </div>
                </section>

                {/* Step 4: Connect */}
                <section id="step-4" aria-labelledby="tezos-step-4-heading">
                    <StepHeader
                        number={TEZOS_GUIDE.steps.step4.number}
                        id="tezos-step-4-heading"
                        title={TEZOS_GUIDE.steps.step4.title}
                        intro={TEZOS_GUIDE.steps.step4.intro}
                    />

                    <div className="mt-5 rounded-xl border border-border bg-card-background p-6">
                        {address ? (
                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <div className="flex items-start gap-3">
                                    <CheckCircle2
                                        className="mt-0.5 h-5 w-5 shrink-0 text-success"
                                        aria-hidden="true"
                                    />
                                    <div>
                                        <p className="font-semibold text-foreground">
                                            {TEZOS_GUIDE.steps.step4.connectedTitle}:{" "}
                                            <span className="font-mono text-sm">
                                                {shortAddress(address)}
                                            </span>
                                        </p>
                                        <p className="mt-1 text-sm text-muted-foreground">
                                            {TEZOS_GUIDE.steps.step4.connectedNote}
                                        </p>
                                    </div>
                                </div>
                                <Link
                                    href={`/wallet/${address}`}
                                    className="inline-flex min-h-[40px] items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                >
                                    View your page
                                </Link>
                            </div>
                        ) : (
                            <div className="flex flex-wrap items-center justify-between gap-4">
                                <button
                                    type="button"
                                    onClick={() => void connect()}
                                    disabled={connecting}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-alea-700 disabled:opacity-60"
                                >
                                    <Wallet className="h-4 w-4" aria-hidden="true" />
                                    {connecting
                                        ? TEZOS_GUIDE.steps.step4.connectingLabel
                                        : TEZOS_GUIDE.steps.step4.buttonLabel}
                                </button>
                                {error && (
                                    <p role="alert" className="text-sm text-destructive">
                                        {error}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                </section>

                {/* Step 5: Do the thing */}
                <section id="step-5" aria-labelledby="tezos-step-5-heading">
                    <StepHeader
                        number={TEZOS_GUIDE.steps.step5.number}
                        id="tezos-step-5-heading"
                        title={TEZOS_GUIDE.steps.step5.title}
                    />

                    <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div
                            id="step-5-collect"
                            className={`flex flex-col justify-between rounded-xl border p-6 transition-colors ${
                                path === "collect"
                                    ? "border-alea-600 bg-card-background ring-1 ring-alea-600"
                                    : "border-border bg-card-background"
                            }`}
                        >
                            <div>
                                <h3 className="text-sm font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                    {TEZOS_GUIDE.steps.step5.collect.heading}
                                </h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                                    {TEZOS_GUIDE.steps.step5.collect.summary}
                                </p>
                            </div>
                            <div className="mt-6 flex flex-wrap gap-3">
                                {TEZOS_GUIDE.steps.step5.collect.links.map((l, idx) => (
                                    <Link
                                        key={l.href}
                                        href={l.href}
                                        className={
                                            idx === 0
                                                ? "inline-flex min-h-[42px] items-center justify-center rounded-md bg-alea-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-alea-700"
                                                : "inline-flex min-h-[42px] items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                        }
                                    >
                                        {l.label}
                                    </Link>
                                ))}
                            </div>
                        </div>

                        <div
                            id="step-5-create"
                            className={`flex flex-col justify-between rounded-xl border p-6 transition-colors ${
                                path === "create"
                                    ? "border-alea-600 bg-card-background ring-1 ring-alea-600"
                                    : "border-border bg-card-background"
                            }`}
                        >
                            <div>
                                <h3 className="text-sm font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                    {TEZOS_GUIDE.steps.step5.create.heading}
                                </h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                                    {TEZOS_GUIDE.steps.step5.create.summary}
                                </p>
                            </div>
                            <div className="mt-6 flex flex-wrap gap-3">
                                <Link
                                    href={TEZOS_GUIDE.steps.step5.create.primary.href}
                                    className="inline-flex min-h-[42px] items-center justify-center rounded-md bg-alea-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-alea-700"
                                >
                                    {TEZOS_GUIDE.steps.step5.create.primary.label}
                                </Link>
                                {TEZOS_GUIDE.steps.step5.create.secondary.map((l) => (
                                    <Link
                                        key={l.href}
                                        href={l.href}
                                        className="inline-flex min-h-[42px] items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
                                    >
                                        {l.label}
                                    </Link>
                                ))}
                            </div>
                        </div>
                    </div>
                </section>
            </div>
        </>
    );
}

function StepHeader({
    number,
    id,
    title,
    intro,
}: {
    number: string;
    id: string;
    title: string;
    intro?: string;
}) {
    return (
        <div className="max-w-3xl">
            <div className="flex items-baseline gap-3">
                <span className="font-mono text-xl font-bold text-alea-700 dark:text-alea-300 sm:text-2xl">
                    Step {number}
                </span>
                <h2
                    id={id}
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    {title}
                </h2>
            </div>
            {intro && (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {intro}
                </p>
            )}
        </div>
    );
}
