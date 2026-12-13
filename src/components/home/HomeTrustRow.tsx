import { Code2, Database, Globe, RefreshCw } from "lucide-react";
import { HOME_COPY } from "@/lib/home";

const ICONS = {
    "on-chain": Database,
    redrawn: RefreshCw,
    permanent: Globe,
    "open-source": Code2,
} as const;

/** Four concise technical guarantees sitting above the footer. */
export function HomeTrustRow() {
    return (
        <section
            aria-label="Platform guarantees"
            className="mx-auto max-w-7xl border-t border-border/70 px-4 py-12 sm:py-14"
        >
            <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
                {HOME_COPY.trust.map((item) => {
                    const Icon = ICONS[item.id];
                    return (
                        <li key={item.id} className="flex items-start gap-3">
                            <span
                                aria-hidden="true"
                                className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card-background text-foreground"
                            >
                                <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground">
                                    {item.title}
                                </p>
                                <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                                    {item.body}
                                </p>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
