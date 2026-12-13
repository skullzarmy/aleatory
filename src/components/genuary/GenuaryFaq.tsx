import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { GENUARY } from "@/lib/genuary";

/**
 * Native `<details>`/`<summary>` FAQ accordion with zero client JavaScript.
 */
export function GenuaryFaq({ showRules = GENUARY.showRules }: { showRules?: boolean }) {
    return (
        <section
            aria-labelledby="genuary-faq-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <h2
                id="genuary-faq-heading"
                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
                {GENUARY.faq.heading}
            </h2>

            <div className="mt-6 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card-background">
                {GENUARY.faq.items.map((item) => (
                    <details key={item.id} className="group">
                        <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/40 sm:px-6 sm:text-base [&::-webkit-details-marker]:hidden">
                            <span>{item.question}</span>
                            <ChevronDown
                                className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                                aria-hidden="true"
                            />
                        </summary>
                        <div className="px-5 pb-5 pt-1 text-sm leading-relaxed text-muted-foreground sm:px-6">
                            <p>
                                {item.answer}
                                {item.link && (
                                    <>
                                        {" "}
                                        {item.link.external ? (
                                            <a
                                                href={item.link.href}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                            >
                                                {item.link.label}
                                            </a>
                                        ) : (
                                            <Link
                                                href={item.link.href}
                                                className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                                            >
                                                {item.link.label}
                                            </Link>
                                        )}
                                        .
                                    </>
                                )}
                            </p>
                        </div>
                    </details>
                ))}
            </div>

            {showRules && (
                <p className="mt-4 text-sm text-muted-foreground">
                    {GENUARY.rules.prefix}{" "}
                    <Link
                        href={GENUARY.rules.href}
                        className="font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary"
                    >
                        {GENUARY.rules.linkLabel}
                    </Link>
                </p>
            )}
        </section>
    );
}
