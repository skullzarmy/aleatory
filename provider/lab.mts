/**
 * Drawing a piece in a Browser Run lab session, over the Chrome DevTools
 * Protocol.
 *
 * Since Chrome 159 (December 14, 2026) the browsers behind Browser Run's REST
 * endpoint answer null to `getContext("webgl")`. Lab sessions still draw
 * WebGL, in software, and take CDP alone, so a piece that needs WebGL comes
 * here with the same document, viewport and wait as `render.mts` asks for.
 *
 * https://developers.cloudflare.com/browser-run/features/lab/
 */

export interface CaptureSettings {
    /** Both sides of the viewport. */
    size: number;
    /** How long the piece has to signal once its document is written. */
    readyMs: number;
    /** How long the whole session may take. */
    limitMs: number;
}

export interface Capture {
    png: Uint8Array;
    /** The root element's own tag, which carries what the harness reported. */
    root: string;
}

/** Open a lab session. `keep_alive` ends one this process never got to close. */
export function openLab(
    config: { accountId: string; apiToken: string },
    keepAliveMs: number,
): WebSocket {
    if (typeof WebSocket === "undefined") {
        throw new Error("a WebGL piece needs Node 22 or newer to render");
    }
    const url =
        `wss://api.cloudflare.com/client/v4/accounts/${config.accountId}` +
        `/browser-run/devtools/browser?keep_alive=${keepAliveMs}&lab=true`;
    // Node's own WebSocket takes headers here. The DOM type has no word for it.
    const init = { headers: { authorization: `Bearer ${config.apiToken}` } };
    return new WebSocket(url, init as unknown as string[]);
}

/** Draw one document in the browser at the other end of `ws`, then close it. */
export async function capture(
    ws: WebSocket,
    html: string,
    { size, readyMs, limitMs }: CaptureSettings,
): Promise<Capture> {
    // biome-ignore lint/suspicious/noExplicitAny: CDP results differ by method.
    type Answer = { resolve: (result: any) => void; reject: (e: Error) => void };
    const waiting = new Map<number, Answer>();
    let lastId = 0;
    let ended: Error | null = null;

    const answer = (id: number, settle: (a: Answer) => void) => {
        const a = waiting.get(id);
        waiting.delete(id);
        if (a) settle(a);
    };
    const end = (why: string) => {
        ended ??= new Error(why);
        for (const id of [...waiting.keys()]) answer(id, (a) => a.reject(ended as Error));
    };

    // The opening handshake waits as answer 0, so it ends the way a call does.
    const opened = new Promise<void>((resolve, reject) => waiting.set(0, { resolve, reject }));
    ws.addEventListener("open", () => answer(0, (a) => a.resolve(undefined)));
    ws.addEventListener("error", () =>
        end("the lab session would not open: check the Cloudflare token and Browser Run's limits"),
    );
    ws.addEventListener("close", () => end("the lab session closed early"));
    ws.addEventListener("message", (event) => {
        const msg = JSON.parse(String(event.data));
        answer(msg.id, (a) =>
            msg.error ? a.reject(new Error(msg.error.message)) : a.resolve(msg.result),
        );
    });
    const limit = setTimeout(() => end("the lab session ran out of time"), limitMs);

    // biome-ignore lint/suspicious/noExplicitAny: as above.
    const send = (method: string, params: object = {}, sessionId?: string): Promise<any> =>
        new Promise((resolve, reject) => {
            if (ended) return reject(ended);
            waiting.set(++lastId, { resolve, reject });
            ws.send(JSON.stringify({ id: lastId, method, params, sessionId }));
        });

    try {
        await opened;
        const { targetId } = await send("Target.createTarget", { url: "about:blank" });
        const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
        await send(
            "Emulation.setDeviceMetricsOverride",
            { width: size, height: size, deviceScaleFactor: 1, mobile: false },
            sessionId,
        );
        const evaluate = async (expression: string) =>
            (await send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)).result
                .value;

        await evaluate(
            `document.open(); document.write(${JSON.stringify(html)}); document.close();`,
        );
        const until = Date.now() + readyMs;
        let root = "";
        while (!root.includes("data-alea-ready")) {
            if (Date.now() > until) throw new Error("the piece never signalled in the lab session");
            await new Promise((r) => setTimeout(r, 100));
            root = String(await evaluate("document.documentElement.cloneNode(false).outerHTML"));
        }
        const { data } = await send("Page.captureScreenshot", { format: "png" }, sessionId);
        return { png: Uint8Array.from(Buffer.from(data, "base64")), root };
    } finally {
        clearTimeout(limit);
        const giveUp = setTimeout(() => end("the lab session did not close"), 5_000);
        await send("Browser.close").catch(() => {});
        clearTimeout(giveUp);
        ws.close();
    }
}
