/**
 * Responsive layout, keyboard/interactive, and axe-core WCAG 2.2 AA audit
 * for The Bridge (/bridge/*), Genuary doc routes, the Genuary stamp card and
 * theater, the picture on generator and piece pages, and Studio's Bridge tour
 * and parameter fields.
 *
 * Run against an existing `npm run build`:
 *   npm run test:bridge-a11y
 *   node scripts/test-bridge-a11y.mjs [--screenshots-dir <path>] [--chrome <path>]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const PORT = 3462;
const BASE = `http://127.0.0.1:${PORT}`;
const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
const chromeIdx = args.indexOf("--chrome");
const CHROME =
    (chromeIdx !== -1 && args[chromeIdx + 1]) ||
    [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ].find((p) => existsSync(p)) ||
    "google-chrome";

const shotsIdx = args.indexOf("--screenshots-dir");
const SHOTS_DIR = shotsIdx !== -1 && args[shotsIdx + 1] ? args[shotsIdx + 1] : null;
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

function loadAxeSource() {
    const axePath = require.resolve("axe-core/axe.min.js");
    return readFileSync(axePath, "utf8");
}

async function waitForUrl(url, timeoutMs = 25_000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            if ((await fetch(url)).ok) return;
        } catch {
            // retry
        }
        await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

class CDP {
    constructor(wsUrl) {
        this.id = 0;
        this.pending = new Map();
        this.consoleErrors = [];
        this.ws = new WebSocket(wsUrl);
        this.ready = new Promise((resolve, reject) => {
            this.ws.addEventListener("open", () => resolve());
            this.ws.addEventListener("error", (e) => reject(e));
        });
        this.ws.addEventListener("message", (event) => {
            const msg = JSON.parse(String(event.data));
            if (msg.id && this.pending.has(msg.id)) {
                const { resolve, reject } = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) reject(new Error(msg.error.message));
                else resolve(msg.result);
            }
            if (msg.method === "Runtime.consoleAPICalled") {
                const { type, args: callArgs } = msg.params;
                const text = callArgs.map((a) => a.value ?? a.description ?? "").join(" ");
                if (type === "error" || /hydrat|mismatch/i.test(text)) {
                    this.consoleErrors.push(`${type}: ${text}`);
                }
            }
            if (msg.method === "Runtime.exceptionThrown") {
                this.consoleErrors.push(
                    `exception: ${msg.params.exceptionDetails?.text ?? "unknown"}`,
                );
            }
            if (msg.method === "Fetch.requestPaused" && this.onRequestPaused) {
                void this.onRequestPaused(msg.params);
            }
        });
    }
    async send(method, params = {}) {
        await this.ready;
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
    async eval(expression) {
        const res = await this.send("Runtime.evaluate", {
            expression,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true,
        });
        if (res.exceptionDetails) {
            throw new Error(res.exceptionDetails.text || "Eval exception");
        }
        return res.result?.value;
    }
    close() {
        this.ws.close();
    }
}

const axeSrc = loadAxeSource();
const isolateHtmlBase64 = Buffer.from(
    readFileSync(join(process.cwd(), "isolate", "index.html"), "utf8"),
).toString("base64");
const ISOLATE_CSP = [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data:",
    "connect-src 'none'",
    "frame-src 'self'",
    "child-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors http://localhost:* http://127.0.0.1:*",
].join("; ");

const server = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", String(PORT)], {
    stdio: "ignore",
    detached: true,
});

function killGroup(child) {
    if (!child?.pid) return;
    try {
        process.kill(-child.pid, "SIGTERM");
    } catch {
        try {
            child.kill("SIGTERM");
        } catch {
            // Already exited.
        }
    }
}

const violations = [];
let checksRun = 0;

try {
    await waitForUrl(`${BASE}/bridge`);

    const debugPort = 9238;
    const chromeFlags = [
        "--headless=new",
        `--remote-debugging-port=${debugPort}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        "--hide-scrollbars",
        ...(process.platform === "linux" ? ["--no-sandbox", "--disable-dev-shm-usage"] : []),
        "about:blank",
    ];
    const chrome = spawn(CHROME, chromeFlags, { stdio: "ignore", detached: true });

    try {
        await waitForUrl(`http://127.0.0.1:${debugPort}/json/version`);
        const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        const page = targets.find((t) => t.type === "page");
        const cdp = new CDP(page.webSocketDebuggerUrl);
        await cdp.send("Page.enable");
        await cdp.send("Runtime.enable");
        await cdp.send("Browser.grantPermissions", {
            origin: BASE,
            permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
        });

        const ALLOWED_ISOLATE_ORIGINS = new Set([
            "http://localhost:4321",
            "https://isolated.aleatory.art",
        ]);

        // Set while a check holds the page's scripts and answers its images itself.
        let settling = null;

        // Serve isolate/index.html to iframe requests without binding any operator dev port.
        cdp.onRequestPaused = async ({ requestId, request }) => {
            try {
                if (settling) {
                    await settling(requestId, request);
                    return;
                }
                const origin = new URL(request.url).origin;
                if (!ALLOWED_ISOLATE_ORIGINS.has(origin)) {
                    await cdp.send("Fetch.continueRequest", { requestId });
                    return;
                }
                await cdp.send("Fetch.fulfillRequest", {
                    requestId,
                    responseCode: 200,
                    responseHeaders: [
                        { name: "content-type", value: "text/html; charset=utf-8" },
                        { name: "content-security-policy", value: ISOLATE_CSP },
                        { name: "x-content-type-options", value: "nosniff" },
                        { name: "referrer-policy", value: "no-referrer" },
                    ],
                    body: isolateHtmlBase64,
                });
            } catch {
                // Request may have been cancelled on navigation.
            }
        };
        const isolatePatterns = [
            { urlPattern: "http://localhost:4321/*" },
            { urlPattern: "https://isolated.aleatory.art/*" },
        ];
        await cdp.send("Fetch.enable", { patterns: isolatePatterns });

        async function setViewportAndTheme(width, height, theme) {
            await cdp.send("Emulation.setDeviceMetricsOverride", {
                width,
                height,
                deviceScaleFactor: 2,
                mobile: width < 768,
            });
            await cdp.send("Emulation.setEmulatedMedia", {
                features: [{ name: "prefers-color-scheme", value: theme }],
            });
        }

        async function openPage(path, width, height, theme, waitMs = 800) {
            await setViewportAndTheme(width, height, theme);
            await cdp.send("Page.navigate", { url: `${BASE}${path}` });
            await new Promise((r) => setTimeout(r, waitMs));
            await cdp.eval(`(() => {
                try {
                    localStorage.setItem('theme', '${theme}');
                    localStorage.setItem('aleatory:genuary-2027-banner-dismissed', '1');
                } catch {}
                const root = document.documentElement;
                root.classList.remove('light', 'dark');
                root.classList.add('${theme}');
                root.style.colorScheme = '${theme}';
            })()`);
            await new Promise((r) => setTimeout(r, 200));
            // The change of theme fades, and a color read part way through is in neither.
            await cdp.eval(
                `Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)).then(() => true)`,
            );
        }

        async function auditCurrent(label, allowCodeOverflow = false) {
            checksRun++;
            const overflow = await cdp.eval(
                `({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth })`,
            );
            if (!allowCodeOverflow && overflow.scrollW > overflow.innerW + 1) {
                violations.push(
                    `OVERFLOW ${label}: scrollWidth=${overflow.scrollW} > innerWidth=${overflow.innerW}`,
                );
            }

            await cdp.eval(`(() => { if (!window.axe) { ${axeSrc} } })()`);
            const axeRes = await cdp.eval(`(async () => {
                const res = await window.axe.run(document, {
                    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
                    rules: {
                        'scrollable-region-focusable': { enabled: true },
                    },
                });
                return res.violations.map(v => ({
                    id: v.id,
                    impact: v.impact,
                    help: v.help,
                    nodes: v.nodes.slice(0, 3).map(n => ({ target: n.target, summary: n.failureSummary })),
                }));
            })()`);

            if (axeRes.length > 0) {
                for (const v of axeRes) {
                    violations.push(
                        `AXE ${label} [${v.impact}] ${v.id}: ${v.help} -> ${JSON.stringify(v.nodes)}`,
                    );
                }
            }
        }

        async function captureShot(name, fullPage = false) {
            if (!SHOTS_DIR) return;
            let clip;
            if (fullPage) {
                const metrics = await cdp.send("Page.getLayoutMetrics");
                clip = {
                    x: 0,
                    y: 0,
                    width: Math.ceil(metrics.cssLayoutViewport.clientWidth),
                    height: Math.ceil(metrics.cssContentSize.height),
                    scale: 1,
                };
            }
            const { data } = await cdp.send("Page.captureScreenshot", {
                format: "png",
                ...(clip ? { clip, captureBeyondViewport: true } : {}),
            });
            writeFileSync(join(SHOTS_DIR, name), Buffer.from(data, "base64"));
            console.log(`captured ${name}`);
        }

        // 1. Audit core Bridge pages across all viewports (320, 390, 768, 1024, 1440, 844x390 landscape)
        const viewports = [
            [320, 700],
            [390, 844],
            [768, 1024],
            [1024, 768],
            [1440, 900],
            [844, 390],
        ];

        for (const [w, h] of viewports) {
            for (const theme of ["dark", "light"]) {
                await openPage("/bridge", w, h, theme, 550);
                await auditCurrent(`/bridge ${w}x${h} ${theme}`);
                if ([390, 1440].includes(w) && h > 400) {
                    await captureShot(`bridge-${w}-${theme}.png`, true);
                }

                await openPage("/bridge/glossary", w, h, theme, 550);
                await auditCurrent(`/bridge/glossary ${w}x${h} ${theme}`);

                await openPage("/bridge/done", w, h, theme, 550);
                await auditCurrent(`/bridge/done (no draft) ${w}x${h} ${theme}`);
            }
        }

        // 1b. The Genuary pages people play on, sample stamp sheet included.
        const EMPTY_CARD = "/genuary/stamps/tz1burnburnburnburnburnburnburjAYjjX";
        for (const [w, h] of viewports) {
            for (const theme of ["dark", "light"]) {
                for (const path of [
                    "/genuary",
                    "/genuary/draw/1",
                    "/genuary/stamps",
                    EMPTY_CARD,
                    "/genuary/theater",
                    "/genuary/wrapped",
                ]) {
                    // The stamps come down one after another, and contrast is read once they have.
                    await openPage(path, w, h, theme, 2000);
                    await auditCurrent(`${path} ${w}x${h} ${theme}`);
                    if ([390, 1440].includes(w) && h > 400) {
                        const name = path === EMPTY_CARD ? "stamps-empty" : path.split("/").pop();
                        await captureShot(`genuary-${name}-${w}-${theme}.png`, true);
                    }
                }
            }
        }

        // Any of the 31 themes can be today's, and no word of one may be cut off on a phone.
        const themes = JSON.parse(readFileSync("src/lib/genuary-themes.json", "utf8")).days;
        for (const w of [320, 390]) {
            await openPage("/genuary", w, 700, "light", 2000);
            const cut = await cdp.eval(`(() => {
                const h1 = document.querySelector('main h1');
                if (!h1) return ['no heading'];
                return ${JSON.stringify(themes.map((t) => t.title))}.filter((title) => {
                    h1.textContent = title;
                    return h1.scrollWidth > h1.clientWidth;
                });
            })()`);
            if (cut.length > 0) violations.push(`THEME cut off at ${w}: ${cut.join(", ")}`);
        }

        // 1c. A cached picture settles before React attaches its handlers. Scripts are
        // held until it has, as on a soft refresh, and it must still show.
        const PICTURED = "KT1AVe3wUpYCTdixPFT7WmimXRFnnRBw6v7h";
        const PIXEL =
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
        const until = async (read, timeoutMs) => {
            const start = Date.now();
            let value = await read();
            while (!value && Date.now() - start < timeoutMs) {
                await new Promise((r) => setTimeout(r, 100));
                value = await read();
            }
            return value;
        };
        const chainAnswers = await fetch(`https://api.shadownet.tzkt.io/v1/contracts/${PICTURED}`, {
            signal: AbortSignal.timeout(10_000),
        }).then(
            (res) => res.ok,
            () => false,
        );
        if (!chainAnswers) console.log("pictures: skipped, the chain is out of reach");
        for (const [path, firstAnswer] of chainAnswers
            ? [
                  [`/generator/${PICTURED}`, 200],
                  [`/generator/${PICTURED}`, 502],
                  [`/piece/${PICTURED}/0`, 200],
              ]
            : []) {
            const held = [];
            let holding = true;
            let answer = firstAnswer;
            settling = async (requestId, request) => {
                if (!request.url.includes("/api/img/")) {
                    if (holding) held.push(requestId);
                    else await cdp.send("Fetch.continueRequest", { requestId });
                    return;
                }
                await cdp.send("Fetch.fulfillRequest", {
                    requestId,
                    responseCode: answer,
                    responseHeaders: [{ name: "content-type", value: "image/png" }],
                    body: answer === 200 ? PIXEL : "",
                });
            };
            await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
            await cdp.send("Fetch.enable", {
                patterns: [
                    { urlPattern: "*/_next/static/chunks/*", resourceType: "Script" },
                    { urlPattern: "*/api/img/*" },
                ],
            });
            await setViewportAndTheme(1440, 900, "light");
            await cdp.send("Page.navigate", { url: `${BASE}${path}` });
            const frame = `document.querySelector('main .aspect-square img.object-contain.transition-opacity')`;
            const settled = await until(
                () => cdp.eval(`location.pathname === '${path}' && Boolean(${frame}?.complete)`),
                20_000,
            );
            answer = 200;
            holding = false;
            for (const requestId of held)
                await cdp.send("Fetch.continueRequest", { requestId }).catch(() => {});
            const shown = await until(
                () =>
                    cdp.eval(
                        `Boolean(${frame}?.classList.contains('opacity-100')) && !${frame}.parentElement.querySelector('.pending-shimmer')`,
                    ),
                8_000,
            );
            console.log(`picture ${path} (${firstAnswer}):`, JSON.stringify({ settled, shown }));
            if (!settled || !shown)
                violations.push(
                    `PICTURE ${path} (${firstAnswer}) failed: ${JSON.stringify({ settled, shown })}`,
                );
        }
        settling = null;
        await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
        await cdp.send("Fetch.enable", { patterns: isolatePatterns });

        // 2. Verify /bridge/glossary 10 rows ("Learn it in Step N") and anchor scroll clearance
        await openPage("/bridge/glossary", 1440, 900, "dark", 600);
        const glossaryLinks = await cdp.eval(`(() => {
            const rows = [...document.querySelectorAll('.glossary-row')];
            return rows.map((row) => {
                const link = row.querySelector('a[href^="/bridge/"]');
                return {
                    id: row.id,
                    text: link?.textContent?.trim() || '',
                    href: link?.getAttribute('href') || '',
                };
            });
        })()`);
        if (glossaryLinks.length !== 10) {
            violations.push(`GLOSSARY expected 10 rows, found ${glossaryLinks.length}`);
        }
        for (const row of glossaryLinks) {
            const m = /^Learn it in Step (\d+)$/.exec(row.text);
            if (!m || row.href !== `/bridge/${m[1]}`) {
                violations.push(`GLOSSARY bad link on #${row.id}: ${JSON.stringify(row)}`);
            }
        }

        await openPage("/bridge/glossary#terminal", 1440, 900, "dark", 600);
        const targetClear = await cdp.eval(`(() => {
            const el = document.getElementById('terminal');
            const header = document.querySelector('header');
            if (!el) return { ok: false, reason: 'missing #terminal' };
            const rect = el.getBoundingClientRect();
            const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
            return { ok: rect.top >= headerBottom - 2, top: rect.top, headerBottom };
        })()`);
        if (!targetClear?.ok) {
            violations.push(
                `GLOSSARY anchor scroll blocked by header: ${JSON.stringify(targetClear)}`,
            );
        }

        // 3. Verify /bridge/local redirects to /bridge/8 and audit doc + Studio routes
        await openPage("/bridge/local", 1440, 900, "dark", 650);
        const localRedirectPath = await cdp.eval("location.pathname");
        if (localRedirectPath !== "/bridge/8") {
            violations.push(`REDIRECT /bridge/local expected /bridge/8, got ${localRedirectPath}`);
        }

        for (const path of ["/docs/genuary-tags", "/docs/genuary-draw", "/studio"]) {
            for (const [w, h] of [
                [320, 700],
                [768, 1024],
                [1440, 900],
            ]) {
                for (const theme of ["dark", "light"]) {
                    await openPage(path, w, h, theme, 550);
                    await auditCurrent(`${path} ${w}x${h} ${theme}`);
                }
            }
        }

        // 4. Audit Span 3 across all breakpoints & compact tabs + medium unmount + 16 tab stops
        for (const [w, h] of viewports) {
            for (const theme of ["dark", "light"]) {
                await openPage("/bridge/3", w, h, theme, 800);
                await auditCurrent(`/bridge/3 (default) ${w}x${h} ${theme}`);

                if (w < 768) {
                    if (w === 390 && theme === "dark") {
                        const compactJump = await cdp.eval(`(async () => {
                            const btn = document.querySelector('[data-bridge-code-note="alea.randBetween(-wobble, wobble)"]');
                            if (!btn) return { ok: false, reason: 'missing Inside the code button' };
                            btn.click();
                            await new Promise(r => setTimeout(r, 350));
                            const codeActive = document.getElementById('bridge-compact-tab-code')?.getAttribute('aria-selected') === 'true';
                            const hasFocusLine = Boolean(document.querySelector('.cm-alea-focus-line'));
                            const newBadges = document.querySelectorAll('.cm-alea-new-badge').length;
                            return { ok: codeActive && hasFocusLine && newBadges > 0, codeActive, hasFocusLine, newBadges };
                        })()`);
                        if (!compactJump?.ok) {
                            violations.push(
                                `COMPACT CODE JUMP failed: ${JSON.stringify(compactJump)}`,
                            );
                        }
                    }

                    await cdp.eval(`document.getElementById('bridge-compact-tab-code')?.click()`);
                    await new Promise((r) => setTimeout(r, 350));
                    await auditCurrent(`/bridge/3 (code tab) ${w}x${h} ${theme}`);

                    await cdp.eval(
                        `document.getElementById('bridge-compact-tab-preview')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 450));
                    await auditCurrent(`/bridge/3 (preview tab) ${w}x${h} ${theme}`);
                } else if (w === 768 && h > 400) {
                    const beforeVersions = await cdp.eval(
                        `document.querySelectorAll('[data-bridge-versions-grid] button').length`,
                    );
                    if (beforeVersions !== 0) {
                        violations.push(
                            `MEDIUM UNMOUNT failed (${theme}): expected 0 version buttons on initial load, got ${beforeVersions}`,
                        );
                    }
                    await cdp.eval(
                        `document.getElementById('bridge-medium-tab-versions')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 500));
                    const afterVersions = await cdp.eval(
                        `document.querySelectorAll('[data-bridge-versions-grid] button').length`,
                    );
                    if (afterVersions !== 16) {
                        violations.push(
                            `MEDIUM VERSIONS failed (${theme}): expected 16 version buttons after opening tab, got ${afterVersions}`,
                        );
                    }
                    await auditCurrent(`/bridge/3 (medium versions) ${w}x${h} ${theme}`);

                    await cdp.eval(
                        `document.querySelector('button[aria-label="Hide lesson"]')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 200));
                    await auditCurrent(`/bridge/3 (medium collapsed) ${w}x${h} ${theme}`);
                } else if (w === 1440 && theme === "dark") {
                    const wideJump = await cdp.eval(`(async () => {
                        const btn = document.querySelector('[data-bridge-code-note="alea.randBetween(-wobble, wobble)"]');
                        if (!btn) return { ok: false, reason: 'missing Inside the code button' };
                        btn.click();
                        await new Promise(r => setTimeout(r, 250));
                        const hasFocusLine = Boolean(document.querySelector('.cm-alea-focus-line'));
                        const newBadges = document.querySelectorAll('.cm-alea-new-badge').length;
                        return { ok: hasFocusLine && newBadges >= 6, hasFocusLine, newBadges };
                    })()`);
                    if (!wideJump?.ok) {
                        violations.push(`WIDE CODE JUMP failed: ${JSON.stringify(wideJump)}`);
                    }
                    const stopsCheck = await cdp.eval(`(() => {
                        const grid = document.querySelector('[data-bridge-versions-grid]');
                        if (!grid) return { ok: false, reason: 'missing grid' };
                        const buttons = [...grid.querySelectorAll('button')];
                        const iframes = [...grid.querySelectorAll('iframe')];
                        const tabbable = [...grid.querySelectorAll('a[href], button, input, select, textarea, iframe, [tabindex]')].filter((el) => {
                            if (el.hasAttribute('disabled')) return false;
                            const ti = el.getAttribute('tabindex');
                            if (ti !== null && Number(ti) < 0) return false;
                            return true;
                        });
                        const allIframesHidden = iframes.every((f) => f.getAttribute('aria-hidden') === 'true' && f.tabIndex === -1);
                        const allLabelsOk = buttons.every((b) => /^Version with seed .+, open larger$/.test(b.getAttribute('aria-label') || ''));
                        return {
                            ok: buttons.length === 16 && tabbable.length === 16 && allIframesHidden && allLabelsOk,
                            buttons: buttons.length,
                            tabbable: tabbable.length,
                            allIframesHidden,
                            allLabelsOk,
                        };
                    })()`);
                    if (!stopsCheck?.ok) {
                        violations.push(`THUMBNAIL STOPS failed: ${JSON.stringify(stopsCheck)}`);
                    }
                }
            }
        }

        // 5. Audit remaining spans (/bridge/1,2,4,5) at 1440 dark + light
        for (const n of [1, 2, 4, 5]) {
            for (const theme of ["dark", "light"]) {
                await openPage(`/bridge/${n}`, 1440, 900, theme, 750);
                await auditCurrent(`/bridge/${n} 1440x900 ${theme}`);
            }
        }

        // 5b. Audit Steps 6, 7, 8 at 320, 390, 768, 1440 (dark + light) and capture required 390 & 1440 shots
        for (const n of [6, 7, 8]) {
            for (const [w, h] of [
                [320, 700],
                [390, 844],
                [768, 1024],
                [1440, 900],
            ]) {
                for (const theme of ["dark", "light"]) {
                    await openPage(`/bridge/${n}`, w, h, theme, 800);
                    await auditCurrent(`/bridge/${n} ${w}x${h} ${theme}`);
                    if ((w === 390 || w === 1440) && h > 400) {
                        await captureShot(`step${n}-${w}-${theme}.png`, n !== 6 || w === 390);
                    }
                }
            }
        }

        async function clickSelector(selector) {
            const rect = await cdp.eval(`(() => {
                const el = document.querySelector(${JSON.stringify(selector)});
                if (!el) return null;
                el.scrollIntoView({ block: 'center' });
                const r = el.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            })()`);
            if (!rect) return false;
            await cdp.send("Input.dispatchMouseEvent", {
                type: "mousePressed",
                x: rect.x,
                y: rect.y,
                button: "left",
                clickCount: 1,
            });
            await cdp.send("Input.dispatchMouseEvent", {
                type: "mouseReleased",
                x: rect.x,
                y: rect.y,
                button: "left",
                clickCount: 1,
            });
            await new Promise((r) => setTimeout(r, 180));
            return true;
        }

        // 6. Interactive + cursor-based adjust pill + typing + keyboard + axe-core with pill shown on Span 1
        for (const theme of ["dark", "light"]) {
            await openPage("/bridge/1", 1440, 900, theme, 900);
            await clickSelector('[data-alea-var="size"]');
            const pillVisible = await cdp.eval(
                `Boolean(document.querySelector('[data-alea-adjust-pill="size"]'))`,
            );
            if (!pillVisible) {
                violations.push(`ADJUST PILL did not open on real click (${theme})`);
            }
            await auditCurrent(`/bridge/1 (with adjust pill shown) 1440x900 ${theme}`);
        }

        await openPage("/bridge/1", 1440, 900, "dark", 900);
        await clickSelector('[data-alea-var="size"]');
        const pillOpenCheck = await cdp.eval(`(async () => {
            const swatch = document.querySelector('[data-alea-swatch]');
            const pill = document.querySelector('[data-alea-adjust-pill="size"]');
            const dec = document.querySelector('button[aria-label="Decrease size"]');
            const strip = document.querySelector('[data-alea-adjust-strip][role="slider"][aria-label="size"]');
            const inc = document.querySelector('button[aria-label="Increase size"]');
            if (!swatch || !pill || !dec || !strip || !inc) {
                return { ok: false, reason: 'missing adjust pill controls' };
            }

            // Click + via pointerdown/pointerup: must step to 301 and keep focus in editor
            inc.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, button: 0 }));
            inc.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, button: 0 }));
            await new Promise(r => setTimeout(r, 200));

            const editorStillFocused = Boolean(document.activeElement?.closest('.cm-editor'));
            const steppedTo301 = document.querySelector('.cm-content')?.textContent?.includes('const size = 301') || false;

            // Drag the strip right by 18px (+3 steps -> 304)
            strip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, clientX: 100, clientY: 10, button: 0 }));
            strip.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 2, clientX: 118, clientY: 10, button: 0 }));
            strip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, clientX: 118, clientY: 10, button: 0 }));
            await new Promise(r => setTimeout(r, 200));
            const scrubbedTo304 = document.querySelector('.cm-content')?.textContent?.includes('const size = 304') || false;

            return {
                ok: editorStillFocused && steppedTo301 && scrubbedTo304,
                editorStillFocused,
                steppedTo301,
                scrubbedTo304,
            };
        })()`);
        // Type a digit directly while pill is visible (uninterrupted typing), then type a letter to verify pill hides
        await cdp.send("Input.insertText", { text: "5" });
        await new Promise((r) => setTimeout(r, 150));
        const typedCheck = await cdp.eval(`(() => {
            const text = document.querySelector('.cm-content')?.textContent || '';
            const hasTyped = /const size = [0-9]*5[0-9]*;/.test(text);
            const pillStillShown = Boolean(document.querySelector('[data-alea-adjust-pill="size"]'));
            return { ok: hasTyped && pillStillShown, hasTyped, pillStillShown };
        })()`);
        await cdp.send("Input.insertText", { text: "a" });
        await new Promise((r) => setTimeout(r, 150));
        const nonNumericHide = await cdp.eval(`!document.querySelector('[data-alea-adjust-pill]')`);

        // Undo the "a", answer quiz, verify Escape exits editor cleanly
        await cdp.send("Input.dispatchKeyEvent", {
            type: "keyDown",
            key: "z",
            code: "KeyZ",
            modifiers: process.platform === "darwin" ? 4 : 2,
        });
        await cdp.send("Input.dispatchKeyEvent", {
            type: "keyUp",
            key: "z",
            code: "KeyZ",
            modifiers: process.platform === "darwin" ? 4 : 2,
        });
        await new Promise((r) => setTimeout(r, 450));

        const interactiveFinish = await cdp.eval(`(async () => {
            const cm = document.querySelector('.cm-content');
            cm?.focus();
            cm?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const escapedEditor = document.activeElement?.textContent?.includes('Exited code editor') || false;
            const pillClosedOnEscape = !document.querySelector('[data-alea-adjust-pill]');

            const radio = document.querySelector('input[type="radio"][value="size"]');
            radio?.click();
            await new Promise(r => setTimeout(r, 150));

            const quizFeedback = document.body.textContent.includes('Right. Each line controls one thing.');
            const sizeStepDone = document.body.textContent.includes('Done: Change size until the circle feels right.');
            return {
                ok: escapedEditor && pillClosedOnEscape && quizFeedback && sizeStepDone,
                escapedEditor,
                pillClosedOnEscape,
                quizFeedback,
                sizeStepDone,
            };
        })()`);
        console.log(
            "interactive span 1 check:",
            JSON.stringify({ pillOpenCheck, typedCheck, nonNumericHide, interactiveFinish }),
        );
        if (!pillOpenCheck?.ok || !typedCheck?.ok || !nonNumericHide || !interactiveFinish?.ok) {
            violations.push(
                `INTERACTIVE Span 1 failed: ${JSON.stringify({ pillOpenCheck, typedCheck, nonNumericHide, interactiveFinish })}`,
            );
        }

        // 7. Glossary popover open + "More in the glossary" link + Escape close on Span 4
        await openPage("/bridge/4", 1440, 900, "dark", 800);
        const glossaryCheck = await cdp.eval(`(async () => {
            const btn = [...document.querySelectorAll('button[aria-expanded]')].find(b => b.textContent?.toLowerCase() === 'seed');
            if (!btn) return { ok: false, reason: 'missing glossary button for seed' };
            btn.click();
            await new Promise(r => setTimeout(r, 100));
            const moreLink = document.querySelector('a[href="/bridge/glossary#seed"]');
            const hasCapitalDef = document.body.textContent.includes('fingerprint of that mint');
            const opened = btn.getAttribute('aria-expanded') === 'true' && hasCapitalDef && Boolean(moreLink);
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const closed = btn.getAttribute('aria-expanded') === 'false';
            return { ok: opened && closed, opened, closed, hasCapitalDef, hasMoreLink: Boolean(moreLink) };
        })()`);
        console.log("glossary popover check:", JSON.stringify(glossaryCheck));
        if (!glossaryCheck?.ok) {
            violations.push(`GLOSSARY popover failed: ${JSON.stringify(glossaryCheck)}`);
        }

        // 8. Step 6 anatomy flow: inherits Step 5 sketch, expanded & editable setup, gutter badges, Start over, and rule-breaking checks
        await cdp.eval(`localStorage.removeItem('aleatory:bridge:v1')`);
        await openPage("/bridge/5", 1440, 900, "dark", 900);
        await clickSelector('[data-alea-var="minCount"]');
        await cdp.eval(`(async () => {
            const inc = document.querySelector('button[aria-label="Increase minCount"]');
            inc?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, button: 0 }));
            inc?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, button: 0 }));
            const start = Date.now();
            while (Date.now() - start < 2000) {
                const p = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
                if (p?.spans?.[5]?.html?.includes('const minCount = 61;')) break;
                await new Promise(r => setTimeout(r, 50));
            }
        })()`);

        await openPage("/bridge/6", 1440, 900, "dark", 950);
        const step6Flow = await cdp.eval(`(async () => {
            const beforeProgress = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
            const entryHtml = beforeProgress?.spans?.[6]?.entryHtml || '';
            const hasExpandedDoctype = document.querySelector('.cm-content')?.textContent?.includes('<!doctype html>') || false;
            const badges = [...document.querySelectorAll('.cm-alea-new-badge')].map(el => el.textContent?.trim());
            const hasThreeRules = document.body.textContent.includes('The three rules') && Boolean(document.querySelector('a[href="/docs/params"]'));
            const hasNewChecksNote = document.body.textContent.includes('These checks read your code instantly.');

            // Open four parts in Inside the code
            const noteBtns = [...document.querySelectorAll('[data-bridge-code-note]')];
            for (const btn of noteBtns.slice(0, 4)) {
                btn.click();
                await new Promise(r => setTimeout(r, 80));
            }
            await new Promise(r => setTimeout(r, 200));
            const partsTicked = document.body.textContent.includes('Done: Open all four parts in Inside the code.');

            // Reset restores Step 5 entry sketch
            const resetBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Start this step over'));
            resetBtn?.click();
            await new Promise(r => setTimeout(r, 500));
            const afterReset = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
            const resetMatches = afterReset?.spans?.[6]?.html === entryHtml && entryHtml.includes('const minCount = 61;');

            return {
                ok: hasExpandedDoctype && badges.length >= 2 && hasThreeRules && hasNewChecksNote && partsTicked && resetMatches,
                hasExpandedDoctype,
                badges,
                hasThreeRules,
                hasNewChecksNote,
                partsTicked,
                resetMatches,
            };
        })()`);
        console.log("step 6 anatomy flow:", JSON.stringify(step6Flow));
        if (!step6Flow?.ok) {
            violations.push(`STEP 6 ANATOMY failed: ${JSON.stringify(step6Flow)}`);
        }

        // Step 6 rule-breaking check: jump to alea.ready() so CodeMirror renders the art section,
        // insert Math.random() above it, then undo -> ticks s6-break-det.
        await cdp.eval(`(async () => {
            const readyNote = document.querySelector('[data-bridge-code-note="alea.ready()"]');
            readyNote?.click();
            await new Promise(r => setTimeout(r, 300));
            const lines = [...document.querySelectorAll('.cm-content .cm-line')];
            const readyIdx = lines.findIndex((l) => l.textContent?.includes('alea.ready();'));
            const target = lines[readyIdx > 0 ? readyIdx - 1 : lines.length - 1];
            target?.scrollIntoView({ block: 'center' });
            document.querySelector('.cm-content')?.focus();
            const range = document.createRange();
            if (target) {
                range.selectNodeContents(target);
                range.collapse(false);
                const sel = window.getSelection();
                sel?.removeAllRanges();
                sel?.addRange(range);
            }
        })()`);
        await cdp.send("Input.insertText", { text: "\nconst r = Math.random();" });
        const detFailed = await cdp.eval(`(async () => {
            const start = Date.now();
            while (Date.now() - start < 2000) {
                if (document.body.textContent.includes('It uses Math.random.')) return true;
                await new Promise(r => setTimeout(r, 50));
            }
            return false;
        })()`);
        await cdp.send("Input.dispatchKeyEvent", {
            type: "keyDown",
            key: "z",
            code: "KeyZ",
            modifiers: process.platform === "darwin" ? 4 : 2,
        });
        await cdp.send("Input.dispatchKeyEvent", {
            type: "keyUp",
            key: "z",
            code: "KeyZ",
            modifiers: process.platform === "darwin" ? 4 : 2,
        });
        const detStepTicked = await cdp.eval(`(async () => {
            const start = Date.now();
            while (Date.now() - start < 2000) {
                if (document.body.textContent.includes('Done: Break the first rule on purpose')) return true;
                await new Promise(r => setTimeout(r, 50));
            }
            return false;
        })()`);
        console.log("step 6 rule-break check:", JSON.stringify({ detFailed, detStepTicked }));
        if (!detFailed || !detStepTicked) {
            violations.push(
                `STEP 6 RULE BREAK failed: ${JSON.stringify({ detFailed, detStepTicked })}`,
            );
        }

        // 9. Step 7 template picker -> create Studio draft -> run 5-step Studio tour -> return to /bridge/7 ticked
        await openPage("/bridge/7", 1440, 900, "dark", 750);
        const studioTourUrl = await cdp.eval(`(async () => {
            const p5Btn = document.querySelector('[data-bridge-template="p5"]');
            p5Btn?.click();
            const input = document.querySelector('input[placeholder="Untitled"]');
            if (!input) return '';
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
            setter?.call(input, 'Morning Study');
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const submit = document.querySelector('button[type="submit"]');
            submit?.click();
            const start = Date.now();
            while (Date.now() - start < 3000) {
                if (location.pathname.startsWith('/studio/') && location.search.includes('tour=bridge')) {
                    return location.pathname + location.search;
                }
                await new Promise(r => setTimeout(r, 100));
            }
            return location.pathname + location.search;
        })()`);
        console.log("step 7 created Studio draft URL:", studioTourUrl);
        if (!studioTourUrl.includes("?tour=bridge")) {
            violations.push(`STEP 7 CREATE failed: got ${studioTourUrl}`);
        } else {
            // Audit Studio with the tour running at 390 and 1440, dark & light
            for (const [w, h] of [
                [390, 844],
                [1440, 900],
            ]) {
                for (const theme of ["dark", "light"]) {
                    await openPage(studioTourUrl, w, h, theme, 900);
                    await auditCurrent(`Studio tour ${w}x${h} ${theme}`);
                    if (w === 1440 && theme === "dark") {
                        await captureShot("studio-tour-1440-dark.png", false);
                    }
                }
            }

            // Walk all 5 steps of the tour and verify Finish tour returns to /bridge/7 ticked
            await openPage(studioTourUrl, 1440, 900, "dark", 900);
            const tourWalk = await cdp.eval(`(async () => {
                const titles = [];
                const hasTopBar = document.body.textContent.includes('The Bridge · Step 7 of 8') && Boolean(document.querySelector('a[href="/bridge/7"]'));
                for (let step = 0; step < 5; step++) {
                    const callout = document.querySelector('[data-bridge-tour-callout]');
                    if (!callout) return { ok: false, reason: 'missing callout at step ' + step, titles };
                    titles.push(callout.querySelector('h2')?.textContent?.trim());
                    const btn = [...callout.querySelectorAll('button')].find(b =>
                        b.textContent?.includes(step === 4 ? 'Finish tour' : 'Next')
                    );
                    if (!btn) return { ok: false, reason: 'missing action button at step ' + step, titles };
                    btn.click();
                    await new Promise(r => setTimeout(r, 250));
                }
                const start = Date.now();
                while (Date.now() - start < 2500) {
                    if (location.pathname === '/bridge/7') break;
                    await new Promise(r => setTimeout(r, 80));
                }
                await new Promise(r => setTimeout(r, 300));
                const onStep7 = location.pathname === '/bridge/7';
                const createTicked = document.body.textContent.includes('Done: Pick a template and create your piece.');
                const tourTicked = document.body.textContent.includes('Done: Take the Studio tour.');
                return {
                    ok: hasTopBar && titles.length === 5 && onStep7 && createTicked && tourTicked,
                    hasTopBar,
                    titles,
                    onStep7,
                    createTicked,
                    tourTicked,
                };
            })()`);
            console.log("studio tour walk:", JSON.stringify(tourWalk));
            if (!tourWalk?.ok) {
                violations.push(`STUDIO TOUR WALK failed: ${JSON.stringify(tourWalk)}`);
            }
        }

        // 10. Step 8 WITH Step 7 draft ("Morning Study", p5.js): Continue + Start fresh cards, download ticks s8-download, Copy confirms "Copied."
        for (const theme of ["dark", "light"]) {
            await openPage("/bridge/8", 1440, 900, theme, 800);
            await auditCurrent(`/bridge/8 (with step 7 draft) 1440x900 ${theme}`);
        }
        await openPage("/bridge/8", 1440, 900, "dark", 700);
        const step8Flow = await cdp.eval(`(async () => {
            let copiedText = '';
            try {
                Object.defineProperty(navigator, 'clipboard', {
                    configurable: true,
                    value: { writeText: async (t) => { copiedText = String(t); } },
                });
            } catch {}
            const pieceBtn = document.querySelector('[data-bridge-download-piece="1"]');
            const pieceLabel = pieceBtn?.textContent?.trim() || '';
            const blankDl = document.querySelector('a[download][href="/templates/p5.zip"]');
            const blankLabel = blankDl?.textContent?.trim() || '';
            const hasReplaceCopy = document.body.textContent.includes('choose Replace above the code')
                && document.body.textContent.includes('choose Export at the top');
            pieceBtn?.click();
            await new Promise(r => setTimeout(r, 150));
            const downloadTicked = document.body.textContent.includes('Done: Download your piece or a blank kit.');
            const copyBtn = document.querySelector('button[aria-label="Copy node serve.mjs"]');
            copyBtn?.click();
            await new Promise(r => setTimeout(r, 150));
            const copiedConfirm = (copyBtn?.textContent?.includes('Copied.') || false) && copiedText === 'node serve.mjs';
            const cb = document.querySelector('input[type="checkbox"]');
            cb?.click();
            await new Promise(r => setTimeout(r, 150));
            const runningTicked = document.body.textContent.includes('Done: Get it running');
            return {
                ok: pieceLabel === 'Download Morning Study' && blankLabel === 'Download a blank p5.js kit' && hasReplaceCopy && downloadTicked && copiedConfirm && runningTicked,
                pieceLabel,
                blankLabel,
                hasReplaceCopy,
                downloadTicked,
                copiedConfirm,
                copiedText,
                runningTicked,
            };
        })()`);
        console.log("step 8 flow (with draft):", JSON.stringify(step8Flow));
        if (!step8Flow?.ok) {
            violations.push(`STEP 8 FLOW failed: ${JSON.stringify(step8Flow)}`);
        }
        const p5ZipRes = await fetch(`${BASE}/templates/p5.zip`);
        if (!p5ZipRes.ok) violations.push(`STARTER KIT ZIP failed: ${p5ZipRes.status}`);

        // 11. /bridge/done with workspaceDraftId set: "You're set up." + "Open my piece" -> /studio/<id>
        for (const [w, h] of [
            [390, 844],
            [1440, 900],
        ]) {
            for (const theme of ["dark", "light"]) {
                await openPage("/bridge/done", w, h, theme, 600);
                await auditCurrent(`/bridge/done (with draft) ${w}x${h} ${theme}`);
                if (w === 1440 && theme === "dark") {
                    const doneCheck = await cdp.eval(`(() => {
                        const heading = document.querySelector('h1')?.textContent?.trim();
                        const openBtn = [...document.querySelectorAll('a')].find(a => a.textContent?.includes('Open my piece'));
                        const href = openBtn?.getAttribute('href') || '';
                        return {
                            ok: heading === "You're set up." && href.startsWith('/studio/'),
                            heading,
                            href,
                        };
                    })()`);
                    console.log("bridge/done check:", JSON.stringify(doneCheck));
                    if (!doneCheck?.ok) {
                        violations.push(`BRIDGE DONE failed: ${JSON.stringify(doneCheck)}`);
                    }
                }
                await captureShot(`bridge-done-${w}-${theme}.png`, true);
            }
        }

        // 11b. Step 8 WITHOUT a Step 7 draft (only Start fresh) + Standalone Studio tour flows
        await openPage("/studio", 1440, 900, "dark", 650);
        await cdp.eval(`(async () => {
            localStorage.removeItem('aleatory:studio-tour-offer-dismissed:v1');
            await new Promise((resolve) => {
                const req = indexedDB.open('aleatory-studio');
                req.onerror = () => resolve();
                req.onsuccess = () => {
                    try {
                        const tx = req.result.transaction('drafts', 'readwrite');
                        tx.objectStore('drafts').clear();
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => resolve();
                    } catch {
                        resolve();
                    }
                };
            });
        })()`);
        await openPage("/bridge/8", 1440, 900, "dark", 650);
        const step8NoDraft = await cdp.eval(`(() => {
            const hasContinue = Boolean(document.querySelector('[data-bridge-download-piece="1"]'));
            const hasStartFresh = document.body.textContent.includes('Start fresh');
            return { ok: !hasContinue && hasStartFresh, hasContinue, hasStartFresh };
        })()`);
        console.log("step 8 flow (no draft):", JSON.stringify(step8NoDraft));
        if (!step8NoDraft?.ok) {
            violations.push(`STEP 8 NO DRAFT failed: ${JSON.stringify(step8NoDraft)}`);
        }

        await openPage("/studio", 1440, 900, "dark", 650);
        const standaloneFromEmpty = await cdp.eval(`(async () => {
            const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Take the Studio tour'));
            if (!btn) return { ok: false, reason: 'missing Take the Studio tour link' };
            btn.click();
            const start = Date.now();
            while (Date.now() - start < 3000) {
                if (location.pathname.startsWith('/studio/') && location.search.includes('tour=studio')) {
                    break;
                }
                await new Promise(r => setTimeout(r, 80));
            }
            await new Promise(r => setTimeout(r, 400));
            const draftPath = location.pathname;
            const hasBridgeBar = document.body.textContent.includes('The Bridge · Step 7 of 8');
            const nameVal = document.querySelector('input[aria-label="Draft name"]')?.value || '';
            const hasCallout = Boolean(document.querySelector('[data-studio-tour-callout="code"]'));
            for (let step = 0; step < 5; step++) {
                const callout = document.querySelector('[data-studio-tour-callout]');
                const nextBtn = [...(callout?.querySelectorAll('button') || [])].find(b =>
                    b.textContent?.includes(step === 4 ? 'Finish tour' : 'Next')
                );
                nextBtn?.click();
                await new Promise(r => setTimeout(r, 200));
            }
            const stayedInStudio = location.pathname === draftPath;
            const tourClosed = !document.querySelector('[data-studio-tour-callout]');
            const announcedFinished = document.body.textContent.includes('Tour finished.');
            return {
                ok: !hasBridgeBar && nameVal === 'Tour sketch' && hasCallout && stayedInStudio && tourClosed && announcedFinished,
                draftPath,
                hasBridgeBar,
                nameVal,
                hasCallout,
                stayedInStudio,
                tourClosed,
                announcedFinished,
            };
        })()`);
        console.log("standalone studio tour (empty drafts):", JSON.stringify(standaloneFromEmpty));
        if (!standaloneFromEmpty?.ok) {
            violations.push(
                `STANDALONE STUDIO TOUR failed: ${JSON.stringify(standaloneFromEmpty)}`,
            );
        }

        if (standaloneFromEmpty?.draftPath) {
            // Calling "Take the Studio tour" again from /studio with an existing draft opens that latest draft.
            await openPage("/studio", 1440, 900, "dark", 650);
            const openedExistingPath = await cdp.eval(`(async () => {
                const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Take the Studio tour'));
                btn?.click();
                const start = Date.now();
                while (Date.now() - start < 3000) {
                    if (location.pathname.startsWith('/studio/') && location.search.includes('tour=studio')) {
                        return location.pathname;
                    }
                    await new Promise(r => setTimeout(r, 80));
                }
                return '';
            })()`);
            if (openedExistingPath !== standaloneFromEmpty.draftPath) {
                violations.push(
                    `STUDIO TOUR EXISTING DRAFT expected ${standaloneFromEmpty.draftPath}, got ${openedExistingPath}`,
                );
            }

            // Audit first-visit banner in dark + light, verify No thanks dismisses permanently, and test header Tour button.
            for (const theme of ["dark", "light"]) {
                await cdp.eval(
                    `localStorage.removeItem('aleatory:studio-tour-offer-dismissed:v1')`,
                );
                await openPage(standaloneFromEmpty.draftPath, 1440, 900, theme, 800);
                const bannerShown = await cdp.eval(
                    `Boolean(document.querySelector('[data-studio-tour-banner]'))`,
                );
                if (!bannerShown) {
                    violations.push(`STUDIO TOUR BANNER missing on first visit (${theme})`);
                }
                await auditCurrent(`Studio first-visit banner 1440x900 ${theme}`);
            }

            const bannerAndButtonCheck = await cdp.eval(`(async () => {
                const noThanks = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'No thanks');
                noThanks?.click();
                await new Promise(r => setTimeout(r, 100));
                const dismissed = !document.querySelector('[data-studio-tour-banner]');
                const tourBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Tour');
                tourBtn?.click();
                await new Promise(r => setTimeout(r, 200));
                const openedFromBtn = Boolean(document.querySelector('[data-studio-tour-callout="code"]'));
                return { ok: dismissed && openedFromBtn, dismissed, openedFromBtn };
            })()`);
            await openPage(standaloneFromEmpty.draftPath, 1440, 900, "dark", 700);
            const staysDismissed = await cdp.eval(
                `!document.querySelector('[data-studio-tour-banner]')`,
            );
            console.log(
                "studio banner & Tour button:",
                JSON.stringify({ ...bannerAndButtonCheck, staysDismissed }),
            );
            if (!bannerAndButtonCheck?.ok || !staysDismissed) {
                violations.push(
                    `STUDIO BANNER/BUTTON failed: ${JSON.stringify({ ...bannerAndButtonCheck, staysDismissed })}`,
                );
            }

            // A parameter field can be cleared and retyped: the row stays, keeps
            // focus and says what is wrong, and the draft keeps its declaration.
            const clickText = (text) =>
                cdp.eval(`(async () => {
                    const all = [...document.querySelectorAll('button')].filter(b => b.offsetParent);
                    all.find(b => b.textContent?.trim().startsWith('${text}'))?.click();
                    await new Promise(r => setTimeout(r, 250));
                })()`);
            const lastRow = `[...document.querySelectorAll('[role="group"][aria-describedby^="param-"]')].at(-1)`;
            const fieldIn = (label) =>
                `[...${lastRow}.querySelectorAll('label')].find(l => l.querySelector('span')?.textContent === '${label}')?.querySelector('input')`;
            const press = async (key, code) => {
                for (const type of ["keyDown", "keyUp"])
                    await cdp.send("Input.dispatchKeyEvent", {
                        type,
                        key,
                        code: key,
                        windowsVirtualKeyCode: code,
                    });
                await new Promise((r) => setTimeout(r, 120));
            };
            // What the panel shows, beside what the draft declares (the tab's count).
            const paramState = (label) =>
                cdp.eval(`(() => {
                    const input = ${fieldIn(label)};
                    return {
                        value: input?.value ?? null,
                        focused: Boolean(input) && document.activeElement === input,
                        rows: document.querySelectorAll('[role="group"][aria-describedby^="param-"]').length,
                        declared: Number([...document.querySelectorAll('nav[aria-label="Workspace panels"] button')].find(b => b.textContent.startsWith('Parameters')).textContent.replace(/\\D/g, '')),
                        error: ${lastRow}?.querySelector('[data-param-errors]')?.textContent ?? '',
                    };
                })()`);
            const retype = async (label, text) => {
                await cdp.eval(`(() => { const i = ${fieldIn(label)}; i.focus(); i.select(); })()`);
                await press("Backspace", 8);
                const cleared = await paramState(label);
                for (const char of text) await cdp.send("Input.insertText", { text: char });
                await new Promise((r) => setTimeout(r, 120));
                return { cleared, typed: await paramState(label) };
            };

            await clickText("Parameters");
            await clickText("Add parameter");
            await clickText("Add parameter");
            const total = (await paramState("Max")).rows;
            const fieldRuns = [
                ["Max", "30"],
                ["Min", "-5.5"],
                ["Step", "0.05"],
                ["Default", "0.25"],
                ["Name in code", "line_scale"],
                ["Label", "Line scale"],
            ];
            for (const [label, text] of fieldRuns) {
                const { cleared, typed } = await retype(label, text);
                const ok =
                    cleared.value === "" &&
                    cleared.error !== "" &&
                    typed.value === text &&
                    typed.error === "" &&
                    [cleared, typed].every(
                        (s) => s.focused && s.rows === total && s.declared === total,
                    );
                console.log(`studio parameter ${label}:`, JSON.stringify({ ok, cleared, typed }));
                if (!ok)
                    violations.push(
                        `STUDIO PARAMETER ${label} failed: ${JSON.stringify({ cleared, typed })}`,
                    );
            }

            await cdp.eval(`(() => {
                const select = ${lastRow}.querySelector('select');
                select.value = 'select';
                select.dispatchEvent(new Event('change', { bubbles: true }));
            })()`);
            const choice = await retype("Options, comma separated", "red, dark blue, ");
            if (
                !choice.cleared.error ||
                choice.typed.value !== "red, dark blue, " ||
                choice.typed.error ||
                choice.typed.rows !== total
            )
                violations.push(`STUDIO PARAMETER options failed: ${JSON.stringify(choice)}`);

            // Half-edited, Publish lands on the message and opens nothing.
            await cdp.eval(`(() => {
                const select = ${lastRow}.querySelector('select');
                select.value = 'number';
                select.dispatchEvent(new Event('change', { bubbles: true }));
            })()`);
            await retype("Max", "");
            for (const [w, h, theme] of [
                [1440, 900, "dark"],
                [390, 844, "light"],
            ]) {
                await setViewportAndTheme(w, h, theme);
                await cdp.eval(
                    `document.documentElement.classList.replace('${theme === "dark" ? "light" : "dark"}', '${theme}')`,
                );
                await new Promise((r) => setTimeout(r, 400));
                await auditCurrent(`Studio parameter mid-edit ${w}x${h} ${theme}`);
                await captureShot(`studio-parameter-mid-edit-${w}-${theme}.png`);
            }
            await clickText("Seeds");
            await clickText("Publish");
            const publishHeld = await cdp.eval(`({
                dialog: Boolean(document.querySelector('#preflight-title')),
                onMessage: document.activeElement?.hasAttribute('data-param-errors') ?? false,
            })`);
            await retype("Max", "1");
            await clickText("Publish");
            const publishOpens = await cdp.eval(
                `Boolean(document.querySelector('#preflight-title'))`,
            );
            console.log(
                "studio publish mid-edit:",
                JSON.stringify({ ...publishHeld, publishOpens }),
            );
            if (publishHeld.dialog || !publishHeld.onMessage || !publishOpens)
                violations.push(
                    `STUDIO PUBLISH MID-EDIT failed: ${JSON.stringify({ ...publishHeld, publishOpens })}`,
                );
        }

        // 12. Verify /bridge/done OG image returns HTTP 200
        const ogRes = await fetch(`${BASE}/bridge/done/opengraph-image`);
        if (!ogRes.ok) violations.push(`DONE OG failed: ${ogRes.status}`);
        else if (SHOTS_DIR) {
            writeFileSync(
                join(SHOTS_DIR, "bridge-done-og.png"),
                Buffer.from(await ogRes.arrayBuffer()),
            );
            console.log("captured bridge-done-og.png");
        }

        if (cdp.consoleErrors.length > 0) {
            for (const err of cdp.consoleErrors) {
                if (/hydrat|mismatch|TypeError|ReferenceError|SyntaxError/i.test(err)) {
                    violations.push(`CONSOLE ${err}`);
                }
            }
        }

        cdp.close();
    } finally {
        killGroup(chrome);
    }
} finally {
    killGroup(server);
}

console.log(`\nCompleted ${checksRun} responsive + axe-core WCAG 2.2 AA audits.`);
if (violations.length > 0) {
    console.error(`\n${violations.length} violation(s):\n${violations.join("\n")}`);
    process.exit(1);
}
console.log("ZERO violations across all viewports, themes, tabs, and Studio tour.\n");
process.exit(0);
