import type { NextRequest } from "next/server";
import { readDesk } from "@/lib/genuary-jury";
import { answer, jurorRoute } from "@/lib/genuary-jury-route";

export const dynamic = "force-dynamic";

/** The signed-in juror's ballot page. */
export async function GET(request: NextRequest) {
    return jurorRoute(request, "desk", async (juror) => answer(await readDesk(juror)));
}
