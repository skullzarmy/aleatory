import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { GENUARY } from "@/lib/genuary";
import { JurorLine } from "./jury/JurorLine";

/** Who picks the weekly winners and the grand prize, with what they picked under them. */
export function JurySection({ children }: { children?: ReactNode }) {
    const { jury } = GENUARY;
    return (
        <section
            id="jury"
            aria-labelledby="genuary-jury-heading"
            className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
        >
            <h2
                id="genuary-jury-heading"
                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
                {jury.heading}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground sm:text-base">{jury.summary}</p>
            <JurorLine />

            <ul className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {jury.members.map((juror) => (
                    <li
                        key={juror.name}
                        className="flex items-center gap-4 rounded-xl border border-border bg-card-background p-5"
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={juror.picture}
                            alt=""
                            width={88}
                            height={88}
                            loading="lazy"
                            className="h-[88px] w-[88px] shrink-0 rounded-full object-cover max-[359px]:h-16 max-[359px]:w-16 lg:h-16 lg:w-16 xl:h-[88px] xl:w-[88px]"
                        />
                        <div className="min-w-0">
                            <h3 className="break-words text-lg font-bold leading-tight text-foreground xl:text-xl">
                                {juror.name}
                            </h3>
                            <p className="mt-1 text-sm text-muted-foreground">
                                {juror.organization}
                            </p>
                            <a
                                href={juror.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-1 inline-flex min-h-[24px] items-center gap-0.5 rounded text-sm font-medium text-genuary underline underline-offset-4 hover:opacity-80"
                            >
                                {juror.linkLabel}
                                <span className="sr-only"> on X</span>
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        </div>
                    </li>
                ))}
            </ul>
            {children}
        </section>
    );
}
