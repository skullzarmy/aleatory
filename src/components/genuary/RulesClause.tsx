import type { ReactNode } from "react";

/** Shared link style for Genuary official rules pages. */
export const RULES_LINK_CLASS =
    "font-medium text-foreground underline underline-offset-4 hover:text-genuary";

/** One numbered clause in a Genuary official rules page. */
export function RulesClause({ number, children }: { number: string; children: ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="w-9 shrink-0 pt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                {number}
            </span>
            <div className="min-w-0 flex-1">{children}</div>
        </li>
    );
}

/** A titled section in a Genuary official rules page. */
export function RulesSection({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground sm:text-xl">{title}</h2>
            {children}
        </section>
    );
}
