import type { Metadata } from "next";
import { JuryRoom } from "@/components/genuary/jury/JuryRoom";

// The tabs above it follow the event's clock.
export const dynamic = "force-dynamic";

/** Reached from a link we send and from the jury's own line on /genuary. */
export const metadata: Metadata = {
    title: "Jury · Genuary 2027",
    robots: { index: false, follow: false },
};

export default function GenuaryJuryPage() {
    return <JuryRoom />;
}
