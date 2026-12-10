/**
 * Responsive layout, keyboard/interactive, and axe-core WCAG 2.2 AA audit
 * for The Bridge (/bridge/*), Genuary doc routes, and Studio's publish path.
 *
 * Run against an existing `npm run build`:
 *   node scripts/test-bridge-a11y.mjs [--screenshots-dir <path>]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = 3462;
const BASE = `http://127.0.0.1:${PORT}`;
const args = process.argv.slice(2);
const chromeIdx = args.indexOf("--chrome");
const CHROME =
    (chromeIdx !== -1 && args[chromeIdx + 1]) ||
    [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ].find((p) => existsSync(p)) ||
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const shotsIdx = args.indexOf("--screenshots-dir");
const SHOTS_DIR = shotsIdx !== -1 && args[shotsIdx + 1] ? args[shotsIdx + 1] : null;
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

async function loadAxeSource() {
    const cache = "/tmp/aleatory-axe-core.min.js";
    if (existsSync(cache)) return readFileSync(cache, "utf8");
    const res = await fetch("https://unpkg.com/axe-core@4.10.2/axe.min.js");
    if (!res.ok) throw new Error(`Failed to fetch axe-core: ${res.status}`);
    const src = await res.text();
    writeFileSync(cache, src);
    return src;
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

const axeSrc = await loadAxeSource();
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
    stdio: "pipe",
});

const violations = [];
let checksRun = 0;

try {
    await waitForUrl(`${BASE}/bridge`);

    const debugPort = 9238;
    const chrome = spawn(
        CHROME,
        [
            "--headless=new",
            `--remote-debugging-port=${debugPort}`,
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-gpu",
            "--hide-scrollbars",
            "about:blank",
        ],
        { stdio: "ignore" },
    );

    try {
        await waitForUrl(`http://127.0.0.1:${debugPort}/json/version`);
        const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        const page = targets.find((t) => t.type === "page");
        const cdp = new CDP(page.webSocketDebuggerUrl);
        await cdp.send("Page.enable");
        await cdp.send("Runtime.enable");

        // Serve isolate/index.html to iframe requests without binding any operator dev port.
        cdp.onRequestPaused = async ({ requestId }) => {
            try {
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
        await cdp.send("Fetch.enable", {
            patterns: [
                { urlPattern: "http://localhost:4321*" },
                { urlPattern: "https://isolated.aleatory.art*" },
            ],
        });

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

        async function openPage(path, width, height, theme, waitMs = 900) {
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
                    // CodeMirror manages internal ARIA/scroll regions outside our page markup; keep all page & widget checks active.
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

        // 1. Audit core Bridge & docs pages across all viewports (320, 390, 768, 1024, 1440, 844x390 landscape)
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
                await openPage("/bridge", w, h, theme, 600);
                await auditCurrent(`/bridge ${w}x${h} ${theme}`);
                if ([390, 768, 1440].includes(w) && h > 400) {
                    await captureShot(`bridge-${w}-${theme}.png`, true);
                }

                await openPage("/bridge/done", w, h, theme, 600);
                await auditCurrent(`/bridge/done ${w}x${h} ${theme}`);
                if ([390, 768, 1440].includes(w) && h > 400) {
                    await captureShot(`bridge-done-${w}-${theme}.png`, true);
                }
            }
        }

        // 2. Audit /bridge/glossary, /bridge/local, /docs/genuary-tags, /docs/genuary-draw, /studio
        for (const path of [
            "/bridge/glossary",
            "/bridge/local",
            "/docs/genuary-tags",
            "/docs/genuary-draw",
            "/studio",
        ]) {
            for (const [w, h] of [
                [320, 700],
                [768, 1024],
                [1440, 900],
            ]) {
                for (const theme of ["dark", "light"]) {
                    await openPage(path, w, h, theme, 600);
                    await auditCurrent(`${path} ${w}x${h} ${theme}`);
                }
            }
        }

        // 3. Audit Span 3 across all breakpoints & compact tabs + capture required screenshots
        for (const [w, h] of viewports) {
            for (const theme of ["dark", "light"]) {
                await openPage("/bridge/3", w, h, theme, 900);
                await auditCurrent(`/bridge/3 (default) ${w}x${h} ${theme}`);

                if (w < 768) {
                    // Compact: switch to Code tab, audit & screenshot
                    await cdp.eval(`document.getElementById('bridge-compact-tab-code')?.click()`);
                    await new Promise((r) => setTimeout(r, 350));
                    await auditCurrent(`/bridge/3 (code tab) ${w}x${h} ${theme}`);
                    if (w === 390) await captureShot(`span3-code-390-${theme}.png`, false);

                    // Compact: switch to Preview tab, audit & screenshot
                    await cdp.eval(
                        `document.getElementById('bridge-compact-tab-preview')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 350));
                    await auditCurrent(`/bridge/3 (preview tab) ${w}x${h} ${theme}`);
                    if (w === 390) await captureShot(`span3-preview-390-${theme}.png`, false);
                } else if (w === 768 && h > 400) {
                    await captureShot(`span3-768-${theme}.png`, false);
                    // Also test collapsed rail on medium
                    await cdp.eval(
                        `document.querySelector('button[aria-label="Hide lesson"]')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 200));
                    await auditCurrent(`/bridge/3 (medium collapsed) ${w}x${h} ${theme}`);
                } else if (w === 1440) {
                    await captureShot(`span3-1440-${theme}.png`, false);
                }
            }
        }

        // 4. Audit every remaining span (/bridge/1..8) at 1440 dark + light
        for (const n of [1, 2, 4, 5, 6, 7, 8]) {
            for (const theme of ["dark", "light"]) {
                await openPage(`/bridge/${n}`, 1440, 900, theme, 800);
                await auditCurrent(`/bridge/${n} 1440x900 ${theme}`);
            }
        }

        // 5. Interactive + keyboard tests on Span 1 (stepper, swatch, quiz, live announcements, Escape exit, glossary popover)
        await openPage("/bridge/1", 1440, 900, "dark", 1100);
        const interactive = await cdp.eval(`(async () => {
            const swatch = document.querySelector('[data-alea-swatch]');
            const numEl = document.querySelector('[data-alea-var="size"]');
            if (!swatch || !numEl) return { ok: false, reason: 'missing swatch or number widget' };

            // Tap number to open NumberStepper
            numEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 }));
            numEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 }));
            await new Promise(r => setTimeout(r, 150));

            const inc = document.querySelector('button[aria-label="Increase"]');
            if (!inc) return { ok: false, reason: 'NumberStepper did not open on tap' };
            inc.click();
            await new Promise(r => setTimeout(r, 450));

            // Close stepper via Escape and test Escape exits editor cleanly to sentinel
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 120));
            const cm = document.querySelector('.cm-content');
            cm?.focus();
            cm?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const escapedEditor = document.activeElement?.textContent?.includes('Exited code editor') || false;

            // Answer quiz option
            const radio = document.querySelector('input[type="radio"][value="size"]');
            radio?.click();
            await new Promise(r => setTimeout(r, 150));

            const liveText = document.querySelector('[role="status"][aria-live="polite"]')?.textContent || '';
            const quizFeedback = document.body.textContent.includes('Right. Each line controls one thing.');
            const sizeStepDone = document.body.textContent.includes('Done: Change size until the circle feels right.');
            const editorUpdated = document.querySelector('.cm-content')?.textContent?.includes('const size = 301') || false;
            return { ok: quizFeedback && sizeStepDone && editorUpdated && escapedEditor, liveText, quizFeedback, sizeStepDone, editorUpdated, escapedEditor };
        })()`);
        console.log("interactive span 1 check:", JSON.stringify(interactive));
        if (!interactive?.ok) {
            violations.push(`INTERACTIVE Span 1 failed: ${JSON.stringify(interactive)}`);
        }

        // 5b. Glossary popover open + Escape close on Span 4 (contains 'seed')
        await openPage("/bridge/4", 1440, 900, "dark", 900);
        const glossaryCheck = await cdp.eval(`(async () => {
            const btn = [...document.querySelectorAll('button[aria-expanded]')].find(b => b.textContent?.toLowerCase() === 'seed');
            if (!btn) return { ok: false, reason: 'missing glossary button for seed' };
            btn.click();
            await new Promise(r => setTimeout(r, 100));
            const opened = btn.getAttribute('aria-expanded') === 'true' && document.body.textContent.includes('a unique code given to each mint');
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const closed = btn.getAttribute('aria-expanded') === 'false';
            return { ok: opened && closed, opened, closed };
        })()`);
        console.log("glossary popover check:", JSON.stringify(glossaryCheck));
        if (!glossaryCheck?.ok) {
            violations.push(`GLOSSARY popover failed: ${JSON.stringify(glossaryCheck)}`);
        }

        // 6. Seed a Bridge draft in IndexedDB and audit Studio's /studio/[draft]/publish path
        await openPage("/bridge/8", 1440, 900, "dark", 700);
        const publishUrl = await cdp.eval(`(async () => {
            const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Open in Studio to publish'));
            btn?.click();
            await new Promise(r => setTimeout(r, 1200));
            return location.pathname + location.search;
        })()`);
        console.log("span 8 studio handoff URL:", publishUrl);
        if (!publishUrl.includes("/publish")) {
            violations.push(`HANDOFF failed: expected /studio/.../publish, got ${publishUrl}`);
        } else {
            for (const [w, h] of [
                [320, 700],
                [390, 844],
                [768, 1024],
                [1440, 900],
            ]) {
                for (const theme of ["dark", "light"]) {
                    await openPage(publishUrl, w, h, theme, 900);
                    await auditCurrent(`Studio publish ${w}x${h} ${theme}`);
                }
            }
        }

        // 7. Verify offline zip + done OG image endpoints return HTTP 200
        const zipRes = await fetch(`${BASE}/bridge/aleatory-bridge-sketches.zip`);
        if (!zipRes.ok) violations.push(`ZIP failed: ${zipRes.status}`);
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
                // Ignore network errors from third-party RPC/IPFS when offline; fail on JS/hydration errors.
                if (/hydrat|mismatch|TypeError|ReferenceError|SyntaxError/i.test(err)) {
                    violations.push(`CONSOLE ${err}`);
                }
            }
        }

        cdp.close();
    } finally {
        chrome.kill("SIGTERM");
    }
} finally {
    server.kill("SIGTERM");
}

console.log(`\nCompleted ${checksRun} responsive + axe-core WCAG 2.2 AA audits.`);
if (violations.length > 0) {
    console.error(`\n${violations.length} violation(s):\n${violations.join("\n")}`);
    process.exit(1);
}
console.log("ZERO violations across all viewports, themes, tabs, and Studio publish path.\n");
