/**
 * Responsive layout, keyboard/interactive, and axe-core WCAG 2.2 AA audit
 * for The Bridge (/bridge/*), Genuary doc routes, and Studio's publish path.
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
                if ([390, 768, 1440].includes(w) && h > 400) {
                    await captureShot(`bridge-${w}-${theme}.png`, true);
                }

                await openPage("/bridge/glossary", w, h, theme, 550);
                await auditCurrent(`/bridge/glossary ${w}x${h} ${theme}`);
                if ([390, 768, 1440].includes(w) && h > 400) {
                    await captureShot(`bridge-glossary-${w}-${theme}.png`, true);
                }

                // Unpublished /bridge/done state
                await openPage("/bridge/done", w, h, theme, 550);
                await auditCurrent(`/bridge/done (unpublished) ${w}x${h} ${theme}`);
                if (w === 1440 && h > 400) {
                    await captureShot(`bridge-done-unpub-${w}-${theme}.png`, true);
                }
            }
        }

        // 2. Verify /bridge/glossary links ("Learn it in Step N") and anchor scroll clearance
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

        await openPage("/bridge/glossary#wallet", 1440, 900, "dark", 600);
        const targetClear = await cdp.eval(`(() => {
            const el = document.getElementById('wallet');
            const header = document.querySelector('header');
            if (!el) return { ok: false, reason: 'missing #wallet' };
            const rect = el.getBoundingClientRect();
            const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
            return { ok: rect.top >= headerBottom - 2, top: rect.top, headerBottom };
        })()`);
        if (!targetClear?.ok) {
            violations.push(
                `GLOSSARY anchor scroll blocked by header: ${JSON.stringify(targetClear)}`,
            );
        }

        // 3. Audit /bridge/local, /docs/genuary-tags, /docs/genuary-draw, /studio
        for (const path of [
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
                    await openPage(path, w, h, theme, 550);
                    await auditCurrent(`${path} ${w}x${h} ${theme}`);
                }
            }
        }

        // 4. Audit Span 3 across all breakpoints & compact tabs + medium unmount check + 16 tab stops check
        for (const [w, h] of viewports) {
            for (const theme of ["dark", "light"]) {
                await openPage("/bridge/3", w, h, theme, 850);
                await auditCurrent(`/bridge/3 (default) ${w}x${h} ${theme}`);

                if (w < 768) {
                    if (w === 390) {
                        await captureShot(`span3-lesson-390-${theme}.png`, true);
                        if (theme === "dark") {
                            // Clicking an "Inside the code" item on compact switches to Code tab and highlights the line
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
                            console.log(
                                "compact Inside the code jump:",
                                JSON.stringify(compactJump),
                            );
                            if (!compactJump?.ok) {
                                violations.push(
                                    `COMPACT CODE JUMP failed: ${JSON.stringify(compactJump)}`,
                                );
                            }
                        }
                    }

                    // Compact: switch to Code tab, audit & screenshot
                    await cdp.eval(`document.getElementById('bridge-compact-tab-code')?.click()`);
                    await new Promise((r) => setTimeout(r, 350));
                    await auditCurrent(`/bridge/3 (code tab) ${w}x${h} ${theme}`);
                    if (w === 390) await captureShot(`span3-code-390-${theme}.png`, false);

                    // Compact: switch to Preview tab, audit & screenshot
                    await cdp.eval(
                        `document.getElementById('bridge-compact-tab-preview')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 450));
                    await auditCurrent(`/bridge/3 (preview tab) ${w}x${h} ${theme}`);
                    if (w === 390) await captureShot(`span3-preview-390-${theme}.png`, false);
                } else if (w === 768 && h > 400) {
                    // Medium: Versions panel must stay unmounted until opened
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
                    await captureShot(`span3-768-${theme}.png`, false);

                    // Also test collapsed rail on medium
                    await cdp.eval(
                        `document.querySelector('button[aria-label="Hide lesson"]')?.click()`,
                    );
                    await new Promise((r) => setTimeout(r, 200));
                    await auditCurrent(`/bridge/3 (medium collapsed) ${w}x${h} ${theme}`);
                } else if (w === 1440) {
                    if (theme === "dark") {
                        // Clicking an "Inside the code" button on wide highlights the matching line + verify New badges
                        const wideJump = await cdp.eval(`(async () => {
                            const btn = document.querySelector('[data-bridge-code-note="alea.randBetween(-wobble, wobble)"]');
                            if (!btn) return { ok: false, reason: 'missing Inside the code button' };
                            btn.click();
                            await new Promise(r => setTimeout(r, 250));
                            const hasFocusLine = Boolean(document.querySelector('.cm-alea-focus-line'));
                            const newBadges = document.querySelectorAll('.cm-alea-new-badge').length;
                            return { ok: hasFocusLine && newBadges >= 6, hasFocusLine, newBadges };
                        })()`);
                        console.log("wide Inside the code jump:", JSON.stringify(wideJump));
                        if (!wideJump?.ok) {
                            violations.push(`WIDE CODE JUMP failed: ${JSON.stringify(wideJump)}`);
                        }
                    }
                    await captureShot(`span3-1440-${theme}.png`, false);
                    if (theme === "dark") {
                        // Verify version thumbnails are single clean controls: exactly 16 tabbable stops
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
                        console.log(
                            "version thumbnails tab stops check:",
                            JSON.stringify(stopsCheck),
                        );
                        if (!stopsCheck?.ok) {
                            violations.push(
                                `THUMBNAIL STOPS failed: ${JSON.stringify(stopsCheck)}`,
                            );
                        }
                    }
                }
            }
        }

        // 5. Audit remaining spans (/bridge/1,2,4,5,6,7,8) at 1440 dark + light
        for (const n of [1, 2, 4, 5, 6, 7, 8]) {
            for (const theme of ["dark", "light"]) {
                await openPage(`/bridge/${n}`, 1440, 900, theme, 750);
                await auditCurrent(`/bridge/${n} 1440x900 ${theme}`);
            }
        }

        // 6. Interactive + keyboard + NumberStepper focus tests on Span 1
        await openPage("/bridge/1", 1440, 900, "dark", 900);
        const interactive = await cdp.eval(`(async () => {
            const swatch = document.querySelector('[data-alea-swatch]');
            const numEl = document.querySelector('[data-alea-var="size"]');
            if (!swatch || !numEl) return { ok: false, reason: 'missing swatch or number widget' };

            // Tap number to open NumberStepper; focus must move to its slider
            numEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 }));
            numEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 10, clientY: 10, button: 0 }));
            await new Promise(r => setTimeout(r, 150));

            const sliderFocused = document.activeElement?.tagName === 'INPUT' && document.activeElement?.type === 'range';

            const inc = document.querySelector('button[aria-label="Increase"]');
            if (!inc) return { ok: false, reason: 'NumberStepper did not open on tap' };
            inc.click();
            await new Promise(r => setTimeout(r, 400));

            // Escape outside the adjuster must NOT close it
            const outside = document.querySelector('h1');
            outside?.setAttribute('tabindex', '-1');
            outside?.focus();
            outside?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 100));
            const stayedOpenOnOutsideEscape = Boolean(document.querySelector('input[type="range"][aria-label="size"]'));

            // Escape INSIDE the adjuster closes it and returns focus to the editor
            const slider = document.querySelector('input[type="range"][aria-label="size"]');
            slider?.focus();
            slider?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            await new Promise(r => setTimeout(r, 120));
            const closedOnInsideEscape = !document.querySelector('input[type="range"][aria-label="size"]');
            const returnedToEditor = Boolean(document.activeElement?.closest('.cm-editor'));

            // Escape inside CodeMirror exits to sentinel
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
            return {
                ok: sliderFocused && stayedOpenOnOutsideEscape && closedOnInsideEscape && returnedToEditor && escapedEditor && quizFeedback && sizeStepDone && editorUpdated,
                sliderFocused,
                stayedOpenOnOutsideEscape,
                closedOnInsideEscape,
                returnedToEditor,
                escapedEditor,
                liveText,
                quizFeedback,
                sizeStepDone,
                editorUpdated,
            };
        })()`);
        console.log("interactive span 1 check:", JSON.stringify(interactive));
        if (!interactive?.ok) {
            violations.push(`INTERACTIVE Span 1 failed: ${JSON.stringify(interactive)}`);
        }

        // 7. Glossary popover open + "More in the glossary" link + Escape close on Span 4
        await openPage("/bridge/4", 1440, 900, "dark", 800);
        const glossaryCheck = await cdp.eval(`(async () => {
            const btn = [...document.querySelectorAll('button[aria-expanded]')].find(b => b.textContent?.toLowerCase() === 'seed');
            if (!btn) return { ok: false, reason: 'missing glossary button for seed' };
            btn.click();
            await new Promise(r => setTimeout(r, 100));
            const moreLink = document.querySelector('a[href="/bridge/glossary#seed"]');
            const hasCapitalDef = document.body.textContent.includes('A unique code given to each mint.');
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

        // 8. Step 6 "Start this step over" test: fresh artist edits Step 5 -> enters Step 6 -> edits -> starts over
        await cdp.eval(`localStorage.removeItem('aleatory:bridge:v1')`);
        await openPage("/bridge/5", 1440, 900, "dark", 900);
        // Customize Step 5 piece so Step 6 carries forward a non-default artist piece
        await cdp.eval(`(async () => {
            const numEl = document.querySelector('[data-alea-var="minCount"]');
            if (numEl) {
                numEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 2, clientX: 10, clientY: 10, button: 0 }));
                numEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2, clientX: 10, clientY: 10, button: 0 }));
                await new Promise(r => setTimeout(r, 150));
                document.querySelector('button[aria-label="Increase"]')?.click();
                const start = Date.now();
                while (Date.now() - start < 2000) {
                    const p = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
                    if (p?.spans?.[5]?.html?.includes('const minCount = 61;') && p?.pieceDraftId) break;
                    await new Promise(r => setTimeout(r, 50));
                }
            }
        })()`);

        await openPage("/bridge/6", 1440, 900, "dark", 950);
        const step6ResetCheck = await cdp.eval(`(async () => {
            const beforeProgress = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
            const entryHtml = beforeProgress?.spans?.[6]?.entryHtml || '';
            const draftId = beforeProgress?.pieceDraftId || '';
            if (!entryHtml || !entryHtml.includes('const minCount = 61;') || !entryHtml.includes('alea.features(')) {
                return { ok: false, reason: 'missing customized step 6 entryHtml', hasEntry: Boolean(entryHtml), draftId };
            }

            // Edit on step 6 (change maxCount from 200 to 201)
            const numEl = document.querySelector('[data-alea-var="maxCount"]');
            if (!numEl) return { ok: false, reason: 'missing maxCount number' };
            numEl.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 3, clientX: 10, clientY: 10, button: 0 }));
            numEl.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 3, clientX: 10, clientY: 10, button: 0 }));
            await new Promise(r => setTimeout(r, 120));
            document.querySelector('button[aria-label="Increase"]')?.click();
            await new Promise(r => setTimeout(r, 500));

            const edited = document.querySelector('.cm-content')?.textContent?.includes('const maxCount = 201;') || false;

            // Click "Start this step over"
            const resetBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Start this step over'));
            resetBtn?.click();
            await new Promise(r => setTimeout(r, 600));

            const afterProgress = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
            const afterHtml = afterProgress?.spans?.[6]?.html || '';

            // Read saved piece draft from IndexedDB ("aleatory-studio" / "drafts")
            const savedDraftHtml = await new Promise((resolve) => {
                const req = indexedDB.open('aleatory-studio');
                req.onerror = () => resolve(null);
                req.onsuccess = () => {
                    const db = req.result;
                    try {
                        const tx = db.transaction('drafts', 'readonly');
                        const get = tx.objectStore('drafts').get(afterProgress.pieceDraftId);
                        get.onsuccess = () => resolve(get.result?.html ?? null);
                        get.onerror = () => resolve(null);
                    } catch {
                        resolve(null);
                    }
                };
            });

            return {
                ok: edited && afterHtml === entryHtml && savedDraftHtml === entryHtml,
                edited,
                progressMatchesEntry: afterHtml === entryHtml,
                draftMatchesEntry: savedDraftHtml === entryHtml,
            };
        })()`);
        console.log("step 6 reset check:", JSON.stringify(step6ResetCheck));
        if (!step6ResetCheck?.ok) {
            violations.push(`STEP 6 RESET failed: ${JSON.stringify(step6ResetCheck)}`);
        }
        await new Promise((r) => setTimeout(r, 900));
        await captureShot("step6-after-reset-1440-dark.png", false);

        // 8b. Step 7 instant code checks: Capture fails immediately on load, Math.random() flips Determinism and back, "Add it for me" passes Capture within 500ms
        await openPage("/bridge/7", 1440, 900, "dark", 700);
        const step7Init = await cdp.eval(`(() => {
            const text = document.body.textContent || '';
            const initialCaptureFail = text.includes('Needs attention') && text.includes('These are quick checks of your code.');
            const initialDetPass = !text.includes('It uses Math.random.');
            return { ok: initialCaptureFail && initialDetPass, initialCaptureFail, initialDetPass };
        })()`);
        if (!step7Init?.ok) {
            violations.push(`STEP 7 INIT failed: ${JSON.stringify(step7Init)}`);
        }

        // Insert Math.random() via real typing in CodeMirror, verify Determinism flips to Needs attention, then remove it
        await cdp.eval(`(() => {
            const lines = document.querySelectorAll('.cm-content .cm-line');
            const target = lines[lines.length - 4] || lines[lines.length - 1];
            target?.scrollIntoView();
            const cm = document.querySelector('.cm-content');
            cm?.focus();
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
        const detFlipped = await cdp.eval(`(async () => {
            const start = Date.now();
            while (Date.now() - start < 2000) {
                if (document.body.textContent.includes('It uses Math.random.')) {
                    return { ok: true, ms: Date.now() - start };
                }
                await new Promise(r => setTimeout(r, 50));
            }
            return { ok: false, ms: Date.now() - start };
        })()`);
        // Remove the typed line via undo (Cmd+Z on macOS, Ctrl+Z on Linux)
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
        const detRestored = await cdp.eval(`(async () => {
            const start = Date.now();
            while (Date.now() - start < 2000) {
                if (!document.body.textContent.includes('It uses Math.random.')) {
                    return { ok: true, ms: Date.now() - start };
                }
                await new Promise(r => setTimeout(r, 50));
            }
            return { ok: false, ms: Date.now() - start };
        })()`);

        const step7Capture = await cdp.eval(`(async () => {
            const hintBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Need a hint?'));
            hintBtn?.click();
            await new Promise(r => setTimeout(r, 80));
            const addBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Add it for me'));
            const t0 = Date.now();
            addBtn?.click();

            while (Date.now() - t0 < 1200) {
                if (document.body.textContent.includes('Done: Get all three checks green.')) {
                    return { ok: true, ms: Date.now() - t0 };
                }
                await new Promise(r => setTimeout(r, 40));
            }
            return { ok: false, ms: Date.now() - t0 };
        })()`);
        console.log(
            "step 7 instant checks:",
            JSON.stringify({ step7Init, detFlipped, detRestored, step7Capture }),
        );
        if (!detFlipped?.ok || !detRestored?.ok || !step7Capture?.ok) {
            violations.push(
                `STEP 7 INSTANT CHECKS failed: ${JSON.stringify({ detFlipped, detRestored, step7Capture })}`,
            );
        }

        // 9. Verify Step 8 has only "Open in Studio to publish" primary action and no "Finish The Bridge" link
        await openPage("/bridge/8", 1440, 900, "dark", 750);
        const step8Check = await cdp.eval(`(() => {
            const hasFinishLink = Boolean(document.querySelector('a[href="/bridge/done"]'));
            const openBtns = [...document.querySelectorAll('button')].filter(b => b.textContent?.includes('Open in Studio to publish'));
            return { ok: !hasFinishLink && openBtns.length === 1, hasFinishLink, openBtnCount: openBtns.length };
        })()`);
        console.log("step 8 actions check:", JSON.stringify(step8Check));
        if (!step8Check?.ok) {
            violations.push(`STEP 8 ACTIONS failed: ${JSON.stringify(step8Check)}`);
        }

        // Handoff to Studio publish path & audit across breakpoints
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
                    await openPage(publishUrl, w, h, theme, 850);
                    await auditCurrent(`Studio publish ${w}x${h} ${theme}`);
                }
            }
        }

        // 10. Test /bridge/done in published state with NO cover yet (renders artist's live saved Bridge draft)
        await openPage("/bridge/done", 1440, 900, "dark", 600);
        await cdp.eval(`(() => {
            const p = JSON.parse(localStorage.getItem('aleatory:bridge:v1') || '{}');
            p.published = {
                address: 'KT1BridgePublishedExample1111111111111',
                title: 'Solar Drift',
                seed: 'bridge-solar-drift',
                publishedAt: Date.now(),
            };
            localStorage.setItem('aleatory:bridge:v1', JSON.stringify(p));
        })()`);
        for (const theme of ["dark", "light"]) {
            await openPage("/bridge/done", 1440, 900, theme, 900);
            await auditCurrent(`/bridge/done (published, live draft no cover) 1440x900 ${theme}`);
            const doneLiveCheck = await cdp.eval(`(() => {
                const heading = document.querySelector('h1')?.textContent?.trim();
                const iframe = document.querySelector('iframe[title="Solar Drift"]');
                return { ok: heading === 'You crossed.' && Boolean(iframe), heading, hasLiveFrame: Boolean(iframe) };
            })()`);
            if (!doneLiveCheck?.ok) {
                violations.push(
                    `DONE LIVE PREVIEW failed (${theme}): ${JSON.stringify(doneLiveCheck)}`,
                );
            }
            await captureShot(`bridge-done-nocover-1440-${theme}.png`, true);
        }

        // 11. Verify offline zip + done OG image endpoints return HTTP 200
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
console.log("ZERO violations across all viewports, themes, tabs, and Studio publish path.\n");
process.exit(0);
