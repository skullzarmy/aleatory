import type { NextRequest } from "next/server";
import { JURY_COOKIE, JURY_SESSION_SECONDS, openSignIn, signIn, signOut } from "@/lib/genuary-jury";
import { answer, juryRoute, readBody } from "@/lib/genuary-jury-route";

export const dynamic = "force-dynamic";

const COOKIE = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/genuary/jury",
} as const;

/** Asks for the message to sign. */
export async function GET(request: NextRequest) {
    return juryRoute(request, "sign-in", async () => answer(await openSignIn()));
}

/** Opens a juror's session with that message, signed. */
export async function POST(request: NextRequest) {
    return juryRoute(request, "session", async () => {
        const body = await readBody(request);
        const text = (key: string) => (typeof body[key] === "string" ? body[key].trim() : "");
        const token = await signIn({
            wallet: text("wallet"),
            nonce: text("nonce"),
            publicKey: text("publicKey"),
            signature: text("signature"),
        });
        const res = answer({ ok: true });
        res.cookies.set(JURY_COOKIE, token, { ...COOKIE, maxAge: JURY_SESSION_SECONDS });
        return res;
    });
}

export async function DELETE(request: NextRequest) {
    return juryRoute(request, "session", async () => {
        await signOut(request.cookies.get(JURY_COOKIE)?.value);
        const res = answer({ ok: true });
        res.cookies.set(JURY_COOKIE, "", { ...COOKIE, maxAge: 0 });
        return res;
    });
}
