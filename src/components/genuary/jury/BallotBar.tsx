"use client";

import { Check, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useState, type RefObject } from "react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SORTS, type View } from "@/lib/genuary-jury-list";
import { FOCUS } from "./style";
import type { Filter } from "./useBallotView";

const CONTROL = `inline-flex min-h-[44px] items-center gap-2 rounded-md border border-muted-foreground/60 bg-background px-3 text-sm font-medium text-foreground transition-colors hover:border-foreground ${FOCUS}`;

/** Search, filters and sort, the same on every ballot. On a phone all but the search folds away. */
export function BallotBar({
    view,
    filters,
    days,
    search,
    onChange,
}: {
    view: View;
    filters: readonly Filter[];
    days: readonly { readonly day: number; readonly theme: string | null }[];
    search: RefObject<HTMLInputElement | null>;
    onChange: (next: Partial<View>) => void;
}) {
    const [open, setOpen] = useState(false);
    const id = useId();
    const on = [view.filter !== "all", view.day !== null, view.sort !== "day"].filter(Boolean);

    return (
        <div role="search" aria-label="Find pieces" className="mt-6 space-y-3">
            <div className="flex flex-wrap gap-2">
                <div className="relative min-w-0 flex-1 basis-full md:basis-0">
                    <Search
                        aria-hidden
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <input
                        ref={search}
                        type="search"
                        value={view.query}
                        onChange={(e) => onChange({ query: e.target.value })}
                        aria-label="Search by title, artist or theme"
                        placeholder="Search by title, artist or theme"
                        autoComplete="off"
                        spellCheck={false}
                        className={`min-h-[44px] w-full rounded-md border border-muted-foreground/60 bg-background pl-9 pr-11 text-base text-foreground placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden ${FOCUS}`}
                    />
                    {view.query && (
                        <button
                            type="button"
                            aria-label="Clear search"
                            onClick={() => {
                                onChange({ query: "" });
                                search.current?.focus();
                            }}
                            className={`absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-foreground hover:bg-accent ${FOCUS}`}
                        >
                            <X aria-hidden className="h-4 w-4" />
                        </button>
                    )}
                </div>
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={id}
                    onClick={() => setOpen(!open)}
                    className={`${CONTROL} w-full justify-center md:hidden`}
                >
                    <SlidersHorizontal aria-hidden className="h-4 w-4" />
                    Filter and sort
                    {on.length > 0 && (
                        <span className="rounded-full bg-foreground px-2 py-0.5 text-xs font-bold text-background">
                            {on.length} on
                        </span>
                    )}
                </button>
                <div className={`${open ? "flex" : "hidden"} w-full gap-2 md:flex md:w-auto`}>
                    <Menu
                        label="Day"
                        value={view.day === null ? "all" : String(view.day)}
                        options={[
                            { id: "all", label: "All days" },
                            ...days.map(({ day, theme }) => ({
                                id: String(day),
                                label: `Day ${day}`,
                                detail: theme,
                            })),
                        ]}
                        onChoose={(day) => onChange({ day: day === "all" ? null : Number(day) })}
                    />
                    <Menu
                        label="Sort"
                        value={view.sort}
                        options={SORTS}
                        // Each press of Shuffle deals again.
                        onChoose={(sort) => onChange({ sort, seed: view.seed + 1 })}
                    />
                </div>
            </div>
            <div
                id={id}
                role="group"
                aria-label="Show"
                className={`${open ? "flex" : "hidden"} flex-wrap gap-2 md:flex`}
            >
                {filters.map((f) => (
                    <button
                        key={f.id}
                        type="button"
                        aria-pressed={view.filter === f.id}
                        onClick={() => onChange({ filter: f.id })}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors ${FOCUS} ${
                            view.filter === f.id
                                ? "border-foreground bg-foreground text-background"
                                : "border-muted-foreground/60 text-foreground hover:border-foreground"
                        }`}
                    >
                        {f.label} <span className="tabular-nums opacity-80">{f.count}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

function Menu<Id extends string>({
    label,
    value,
    options,
    onChoose,
}: {
    label: string;
    value: Id;
    options: readonly {
        readonly id: Id;
        readonly label: string;
        readonly detail?: string | null;
    }[];
    onChoose: (id: Id) => void;
}) {
    const chosen = options.find((o) => o.id === value) ?? options[0];
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button type="button" className={`${CONTROL} flex-1 justify-between md:flex-none`}>
                    <span>
                        <span className="text-muted-foreground">{label}:</span> {chosen.label}
                    </span>
                    <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] w-72 overflow-y-auto"
            >
                {options.map((o) => (
                    <DropdownMenuItem
                        key={o.id}
                        role="menuitemradio"
                        aria-checked={o.id === value}
                        onSelect={() => onChoose(o.id)}
                        className="min-h-[40px] justify-between"
                    >
                        <span className="min-w-0">
                            {o.label}
                            {o.detail && (
                                <span className="text-muted-foreground"> · {o.detail}</span>
                            )}
                        </span>
                        {o.id === value && <Check aria-hidden className="shrink-0" />}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
