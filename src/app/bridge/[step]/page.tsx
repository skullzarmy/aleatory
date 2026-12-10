import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BRIDGE_SPANS, bridgeSpanTitle, getBridgeSpan } from "@/lib/bridge-content";
import { BridgeSpanView } from "@/components/bridge/BridgeSpanView";

export function generateStaticParams() {
    return BRIDGE_SPANS.map((span) => ({ step: String(span.number) }));
}

export async function generateMetadata({
    params,
}: {
    params: Promise<{ step: string }>;
}): Promise<Metadata> {
    const { step } = await params;
    const span = getBridgeSpan(Number(step));
    if (!span) return { title: "The Bridge" };
    return {
        alternates: { canonical: `/bridge/${span.number}` },
        title: bridgeSpanTitle(span),
        description: span.youllBeAbleTo,
    };
}

export default async function BridgeSpanPage({ params }: { params: Promise<{ step: string }> }) {
    const { step } = await params;
    const span = getBridgeSpan(Number(step));
    if (!span) notFound();
    return <BridgeSpanView span={span} />;
}
