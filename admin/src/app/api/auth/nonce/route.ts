import { NextResponse } from "next/server";
import { issueAuthNonce } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
    const issued = await issueAuthNonce();
    return NextResponse.json(issued);
}
