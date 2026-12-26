import type { NextRequest } from "next/server";
import { saveForGrand } from "@/lib/genuary-jury";
import { answer, jurorRoute, readBody } from "@/lib/genuary-jury-route";

export const dynamic = "force-dynamic";

/** Saves an entry for the grand prize, or takes it back. */
export async function POST(request: NextRequest) {
    return jurorRoute(request, "saves", async (juror) => {
        const { generator, saved } = await readBody(request);
        return answer({ saves: await saveForGrand(juror, String(generator), saved === true) });
    });
}
