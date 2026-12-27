import { NextResponse } from "next/server";
import { theaterPlaylist } from "@/lib/genuary-playlist";

export const dynamic = "force-dynamic";

/** The entries in the show, polled by a theater left running so new ones join it. */
export async function GET() {
    try {
        return NextResponse.json({ entries: await theaterPlaylist() });
    } catch {
        return NextResponse.json({ error: "Try again shortly." }, { status: 503 });
    }
}
