/**
 * A piece that needs WebGL is drawn where there is some, or not published.
 *
 *   npx tsx provider/lab.test.mts
 *
 * `render()` runs whole, against two local Chromes standing in for Browser
 * Run: one with WebGL off, as its REST endpoint is, and one drawing it in
 * software, as a lab session does. With no Chrome here, that half is skipped.
 */
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capture } from "./lab.mts";
import { render } from "./render.mts";

const CHROME = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
].find((p) => existsSync(p));

const NO_WEBGL = ["--disable-3d-apis"];
const SOFTWARE_WEBGL = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

const config = { accountId: "acct", apiToken: "tok" };
const settings = { size: 1000, readyMs: 22_000, limitMs: 60_000 };

let failures = 0;
async function check(name: string, fn: () => Promise<void>) {
    try {
        await fn();
        console.log(`  ok  ${name}`);
    } catch (e) {
        failures++;
        console.error(`  FAIL ${name}\n       ${(e as Error).message}`);
    }
}

const profiles: string[] = [];
const browsers: ChildProcess[] = [];

/** A fresh Chrome, and the address its protocol answers on. */
function chrome(flags: string[]): Promise<string> {
    const profile = mkdtempSync(join(tmpdir(), "aleatory-chrome-"));
    profiles.push(profile);
    const child = spawn(
        CHROME as string,
        [
            "--headless=new",
            "--remote-debugging-port=0",
            `--user-data-dir=${profile}`,
            "--no-first-run",
            "--no-default-browser-check",
            "--hide-scrollbars",
            ...flags,
            ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : []),
            "about:blank",
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
    );
    browsers.push(child);
    return new Promise((resolve, reject) => {
        let said = "";
        child.stderr?.on("data", (chunk) => {
            said += chunk;
            const m = said.match(/DevTools listening on (ws:\S+)/);
            if (m) resolve(m[1]);
        });
        child.on("exit", () => reject(new Error(`chrome never listened: ${said.slice(-300)}`)));
    });
}

const RealWebSocket = globalThis.WebSocket;
const realFetch = globalThis.fetch;

interface Opened {
    url: string;
    init: { headers: { authorization: string } };
}

/**
 * Render through a REST endpoint with no WebGL and a lab session started with
 * `labFlags`. Returns the piece and every lab session the renderer opened.
 */
async function rendered(code: string, labFlags: string[], deps: string[] = []) {
    const opened: Opened[] = [];
    const lab = await chrome(labFlags);
    globalThis.fetch = (async (_url: string, init: { body: string }) => {
        const shot = await capture(
            new RealWebSocket(await chrome(NO_WEBGL)),
            JSON.parse(init.body).html,
            settings,
        );
        return Response.json({
            success: true,
            result: { screenshot: Buffer.from(shot.png).toString("base64"), content: shot.root },
        });
    }) as unknown as typeof fetch;
    globalThis.WebSocket = class extends RealWebSocket {
        constructor(url: string, init: unknown) {
            super(lab);
            opened.push({ url, init: init as Opened["init"] });
        }
    } as unknown as typeof WebSocket;
    try {
        return { piece: await render({ code, seed: "ooSeed", deps }, config), opened };
    } finally {
        globalThis.fetch = realFetch;
        globalThis.WebSocket = RealWebSocket;
    }
}

const page = (script: string) =>
    `<canvas id="c" width="1000" height="1000"></canvas><script>
     var c = document.getElementById("c");${script}</script>`;
const RED_2D = `var x = c.getContext("2d"); x.fillStyle = "#f00"; x.fillRect(0, 0, 1000, 1000);`;
const RED_WEBGL = `var gl = c.getContext("webgl2");
    gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);`;
const READY = `$alea.features({ Kind: "test" }); $alea.ready();`;

async function main() {
    console.log("\nPieces that need WebGL\n");

    await check("a lab session that never opens fails the render", async () => {
        globalThis.fetch = (async () =>
            Response.json({
                success: true,
                result: { screenshot: "AAAA", content: '<html data-alea-no-webgl="1">' },
            })) as unknown as typeof fetch;
        globalThis.WebSocket = class extends EventTarget {
            constructor() {
                super();
                setTimeout(() => this.dispatchEvent(new Event("error")));
            }
            close() {}
        } as unknown as typeof WebSocket;
        try {
            await assert.rejects(
                () => render({ code: "<div></div>", seed: "ooSeed" }, config),
                /lab session would not open/,
            );
        } finally {
            globalThis.fetch = realFetch;
            globalThis.WebSocket = RealWebSocket;
        }
    });

    if (!CHROME) {
        console.log("  --  no Chrome here, so nothing was drawn\n");
        process.exit(failures === 0 ? 0 : 1);
    }

    const flat = await rendered(page(RED_2D + READY), SOFTWARE_WEBGL);

    await check("a 2D piece keeps the REST picture and opens no lab session", async () => {
        assert.equal(flat.opened.length, 0);
        assert.equal(flat.piece.autoCaptured, false);
        assert.deepEqual(flat.piece.features, { Kind: "test" });
    });

    await check("a 2D canvas asked for WebGL as well opens no lab session", async () => {
        const { piece, opened } = await rendered(
            page(`${RED_2D} c.getContext("webgl"); ${READY}`),
            SOFTWARE_WEBGL,
        );
        assert.equal(opened.length, 0);
        assert.deepEqual(piece.png, flat.piece.png);
    });

    await check("a WebGL piece is drawn in a lab session, pixels and traits", async () => {
        const { piece, opened } = await rendered(page(RED_WEBGL + READY), SOFTWARE_WEBGL);
        assert.equal(opened.length, 1);
        assert.match(opened[0].url, /\/accounts\/acct\/browser-run\/devtools\/browser\?.*lab=true/);
        assert.equal(opened[0].init.headers.authorization, "Bearer tok");
        assert.deepEqual(piece.png, flat.piece.png);
        assert.equal(piece.autoCaptured, false);
        assert.deepEqual(piece.features, { Kind: "test" });
    });

    await check("a WebGL piece is never published from a browser with none", async () => {
        await assert.rejects(
            () => rendered(page(RED_WEBGL + READY), NO_WEBGL),
            /needs WebGL and the lab session has none/,
        );
    });

    const three = await realFetch("https://unpkg.com/three@0.160.1/build/three.min.js")
        .then((r) => (r.ok ? r.text() : null))
        .catch(() => null);
    if (three === null) {
        console.log("  --  three.js could not be fetched, so its check was skipped");
    } else {
        await check("a three.js piece is drawn in a lab session", async () => {
            const { piece, opened } = await rendered(
                `<style>body{background:#1c1d1f}</style><script>
                var scene = new THREE.Scene();
                var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10);
                camera.position.z = 3;
                scene.add(new THREE.Mesh(
                    new THREE.BoxGeometry(9, 9, 1),
                    new THREE.MeshBasicMaterial({ color: 0xff0000 })
                ));
                var renderer = new THREE.WebGLRenderer();
                renderer.setSize(innerWidth, innerHeight);
                document.body.appendChild(renderer.domElement);
                renderer.render(scene, camera);
                ${READY}</script>`,
                SOFTWARE_WEBGL,
                [three],
            );
            assert.equal(opened.length, 1);
            assert.deepEqual(piece.png, flat.piece.png);
            assert.deepEqual(piece.features, { Kind: "test" });
        });
    }

    console.log(failures === 0 ? "\nAll drawn.\n" : `\n${failures} failed.\n`);
    process.exitCode = failures === 0 ? 0 : 1;
}

main()
    .catch((e) => {
        console.error(e);
        process.exitCode = 1;
    })
    .finally(() => {
        for (const b of browsers) b.kill("SIGKILL");
        for (const p of profiles) rmSync(p, { recursive: true, force: true, maxRetries: 5 });
        process.exit();
    });
