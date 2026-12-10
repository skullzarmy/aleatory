import type { Metadata } from "next";
import { BRIDGE_DONE } from "@/lib/bridge-content";
import { BridgeDoneView } from "@/components/bridge/BridgeDoneView";

export const metadata: Metadata = {
    alternates: { canonical: "/bridge/done" },
    title: "You crossed · The Bridge",
    description: BRIDGE_DONE.shareLine,
    openGraph: {
        type: "website",
        title: "You crossed · The Bridge · Aleatory",
        description: BRIDGE_DONE.shareLine,
    },
    twitter: {
        card: "summary_large_image",
        title: "You crossed · The Bridge · Aleatory",
        description: BRIDGE_DONE.shareLine,
    },
};

export default function BridgeDonePage() {
    return <BridgeDoneView />;
}
