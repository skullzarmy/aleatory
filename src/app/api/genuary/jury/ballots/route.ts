import type { NextRequest } from "next/server";
import { castVote } from "@/lib/genuary-jury";
import { answer, jurorRoute, readBody } from "@/lib/genuary-jury-route";

export const dynamic = "force-dynamic";

/** Takes the signed-in juror's signed ballot. */
export async function POST(request: NextRequest) {
    return jurorRoute(request, "ballots", async (juror) =>
        answer({ ballot: await castVote(juror, await readBody(request)) }),
    );
}
