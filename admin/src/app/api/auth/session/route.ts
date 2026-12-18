import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        return NextResponse.json({ session });
    });
}
