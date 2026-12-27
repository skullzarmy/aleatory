/** What the jury's API routes share: the cookie, the pace, and how a refusal is said. */
import { NextResponse, type NextRequest } from "next/server";
import { JURY_COOKIE, JURY_ONLY, jurorOf, JuryRefusal } from "./genuary-jury";
import { addToCounter, getGenuaryStorePrefix } from "./genuary-store";

const NO_STORE = { "Cache-Control": "no-store" };
/** Requests one caller may make of one route in a minute. */
const PER_MINUTE = 40;
/** A juror stars as fast as they can look, and several may sit behind one address. */
export const STARS_PER_MINUTE = 300;

export function answer(body: unknown, status = 200): NextResponse {
    return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
    const body = (await request.json().catch(() => null)) as unknown;
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

/** Runs one request. `name` keeps each route's own count. */
export async function juryRoute(
    request: NextRequest,
    name: string,
    run: () => Promise<NextResponse>,
    perMinute = PER_MINUTE,
): Promise<NextResponse> {
    try {
        // Netlify sets this one itself, so a caller cannot pick its own.
        const caller = request.headers.get("x-nf-client-connection-ip");
        if (caller) {
            const key = `${getGenuaryStorePrefix()}jury:pace:${name}:${caller}`;
            if ((await addToCounter(key, 1, 60)) > perMinute) {
                return answer({ error: "Give it a minute, then try again." }, 429);
            }
        }
        return await run();
    } catch (err) {
        if (err instanceof JuryRefusal) return answer({ error: err.message }, err.status);
        console.error("[genuary-jury] %s failed:", name, err);
        return answer({ error: "Voting is down right now. Try again in a few minutes." }, 503);
    }
}

/** The same, for a signed-in juror. */
export function jurorRoute(
    request: NextRequest,
    name: string,
    run: (juror: string) => Promise<NextResponse>,
    perMinute = PER_MINUTE,
): Promise<NextResponse> {
    return juryRoute(
        request,
        name,
        async () => {
            const juror = await jurorOf(request.cookies.get(JURY_COOKIE)?.value);
            return juror ? run(juror) : answer({ error: JURY_ONLY }, 401);
        },
        perMinute,
    );
}
