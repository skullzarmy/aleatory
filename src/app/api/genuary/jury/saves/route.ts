import type { NextRequest } from "next/server";
import { setSaved } from "@/lib/genuary-jury";
import { answer, jurorRoute, readBody } from "@/lib/genuary-jury-route";

export const dynamic = "force-dynamic";

/** Stars a piece, or takes the star back. */
export async function POST(request: NextRequest) {
    return jurorRoute(request, "saves", async (juror) => {
        const { generator, saved } = await readBody(request);
        return answer({ saves: await setSaved(juror, String(generator), saved === true) });
    });
}
