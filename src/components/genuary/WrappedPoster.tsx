import { stampPile } from "@/lib/genuary-wrapped";
import type { WrappedStory } from "@/lib/genuary-wrapped-read";

/** The month's one line in the largest type on the page, over every stamp it earned. */
export function WrappedPoster({ story }: { story: WrappedStory }) {
    const { headline, month } = story;
    if (!headline) return null;
    return (
        <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-white/20 bg-[#15171b] p-6 text-white sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
            <p className="min-w-0">
                <span className="block font-mono text-8xl font-bold leading-[0.85] tracking-tighter text-[#ff7a55] sm:text-[10rem]">
                    {headline.figure}
                </span>{" "}
                <span className="mt-4 block text-balance text-2xl font-semibold tracking-tight sm:mt-6 sm:text-4xl">
                    {headline.line}
                </span>
            </p>
            <div
                aria-hidden
                className="[&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
                // Our own drawing. A seed only ever reaches it as a hash.
                dangerouslySetInnerHTML={{ __html: stampPile(month.card, 640, 560) }}
            />
        </div>
    );
}
