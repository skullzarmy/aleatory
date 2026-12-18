import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { issueAuthNonce } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
    return withStoreGuard(async () => {
        const issued = await issueAuthNonce();
        return NextResponse.json(issued);
    });
}
