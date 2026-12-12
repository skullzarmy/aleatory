import type { Metadata } from "next";
import { BRIDGE_OVERVIEW } from "@/lib/bridge-content";
import { BridgeOverview } from "@/components/bridge/BridgeOverview";

export const metadata: Metadata = {
    alternates: { canonical: "/bridge" },
    title: "The Bridge",
    description: BRIDGE_OVERVIEW.lead,
    openGraph: {
        type: "website",
        title: "The Bridge · Aleatory",
        description: BRIDGE_OVERVIEW.lead,
    },
};

export default function BridgePage() {
    return <BridgeOverview />;
}
