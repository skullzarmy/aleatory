/**
 * ALEATORY-001, checked against every place that implements it: the isolate
 * that runs a piece on this site, the renderer that produces the canonical
 * image, the dev harness inside every template an artist downloads, and the
 * library resolvers on both sides of the wire.
 *
 * A harness that drifts is discovered after publishing. Source of truth is
 * docs/interface.md, so when the spec changes this fails until the
 * implementations follow.
 *
 * **What this cannot do.** Most of the checks below read source text and look
 * for a pattern in it. That catches a rule being deleted and it catches a
 * regression coming back, because the pattern was written knowing what the
 * mistake looked like. It cannot catch a new one. A check that
 * `/v1/operations/${hash}` appears in `ops.ts` passes just as happily for a URL
 * that does not work, since the check is written afterwards and made to match
 * whatever is there.
 *
 * Two bugs shipped behind checks of exactly this shape, days apart, both of
 * them a query parameter the indexer ignores. Reading a file cannot tell you
 * that. `indexer.test.ts` sends the queries and reads the answers, and that is
 * the file to add to when the app starts depending on something new from
 * outside itself.
 *
 * Run: npm test
 */

import { globSync, readFileSync } from "node:fs";
import { SUGGESTED, specFor } from "./libraries";
import { buildDocument as embedDocument } from "../../embed/src/core/document";
import { buildDocument as rendererDocument } from "../../provider/render.mjs";

let failures = 0;

function check(name: string, ok: boolean, detail?: string) {
    if (ok) {
        console.log(`  ok   ${name}`);
    } else {
        failures++;
        console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
    }
}

const read = (p: string) => readFileSync(p, "utf8");

/** §7. The whole of `$alea`, and a renderer installs exactly this. */
const SURFACE = [
    "seed",
    "random",
    "rand",
    "randInt",
    "randBetween",
    "pick",
    "chance",
    "params",
    "param",
    "features",
    "ready",
];

/**
 * Everything that installs `$alea`, templates included: the dev harness is the
 * one an artist develops against.
 */
const HARNESSES: { name: string; path: string; renderer: boolean }[] = [
    { name: "isolate", path: "isolate/index.html", renderer: true },
    { name: "renderer", path: "provider/render.mts", renderer: true },
    { name: "template vanilla", path: "public/templates/vanilla/index.html", renderer: false },
    { name: "template svg", path: "public/templates/svg/index.html", renderer: false },
    { name: "template p5", path: "public/templates/p5/index.html", renderer: false },
    { name: "template custom", path: "public/templates/custom/index.html", renderer: false },
];

/**
 * Pull one `function name(...) { ... }` out of source text by counting
 * braces, not by a regex that assumes a particular body shape. The function
 * being extracted is exactly the thing under test, so the extraction cannot
 * assume anything about its contents.
 */
function extractFunction(src: string, name: string): string {
    const start = src.indexOf(`function ${name}`);
    if (start < 0) throw new Error(`function ${name} not found`);
    let depth = 0;
    let opened = false;
    let i = start;
    for (; i < src.length; i++) {
        if (src[i] === "{") {
            depth++;
            opened = true;
        } else if (src[i] === "}") {
            depth--;
            if (opened && depth === 0) {
                i++;
                break;
            }
        }
    }
    return src.slice(start, i);
}

/**
 * The statements between `sfc32`'s definition and the `Math.random =`
 * assignment every harness makes right after seeding — `var s = xmur3(...)`,
 * `var rand = sfc32(...)`, and anything else a harness does to `rand` before
 * handing it to the piece. Extracted as text, not reconstructed, because a
 * reconstruction can only re-assert what this file already assumes a harness
 * does; it was a hand-written `xmur3(seed); sfc32(s(), s(), s(), s())` here
 * that let four templates warm the stream 16 extra times with every check
 * above still green, since none of them actually ran a template's own
 * seeding code.
 */
function seedingBlock(src: string): string {
    const sfc32Text = extractFunction(src, "sfc32");
    const after = src.indexOf(sfc32Text) + sfc32Text.length;
    const assignment = /Math\.random\s*=/.exec(src.slice(after));
    if (!assignment) throw new Error("no Math.random assignment found after sfc32");
    return src.slice(after, after + assignment.index);
}

/**
 * The first few numbers a harness's own xmur3 + sfc32 and its own seeding
 * statements, as they actually appear in its source, produce for a fixed
 * seed. Not a string match and not this file's idea of how seeding goes:
 * `seedingBlock` is run verbatim, so a harness that passes the magic-number
 * checks below but warms the stream extra times, or seeds it differently,
 * fails here instead of being discovered after a piece has minted.
 */
function firstDraws(src: string, seed: string, n: number): number[] {
    // Isolate and the renderer read `CFG.seed`; templates read a bare
    // `seed` already in scope above their harness block. Both defined, so
    // whichever the extracted statements reach for resolves.
    const code =
        extractFunction(src, "xmur3") +
        "\n" +
        extractFunction(src, "sfc32") +
        "\n" +
        `var seed = ${JSON.stringify(seed)};\n` +
        `var CFG = { seed: seed };\n` +
        seedingBlock(src) +
        "\nreturn { rand: rand };";
    const { rand } = new Function(code)() as { rand: () => number };
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(rand());
    return out;
}

/**
 * `provider/render.mts` reads the core from `src/lib/harness-core.js` at run
 * time (`readFileSync`) rather than typing it inline, so its own file no
 * longer contains literal `function xmur3`/`function sfc32` text — just an
 * `import`. Splice the shared core in before any check reads this file as
 * source text, or every check below would need its own special case instead
 * of this one.
 */
const HARNESS_CORE_TEXT = (() => {
    const file = readFileSync("src/lib/harness-core.js", "utf8");
    return file.slice(file.indexOf("function xmur3"));
})();
function effectiveSource(h: (typeof HARNESSES)[number]): string {
    const src = read(h.path);
    return h.path === "provider/render.mts"
        ? src.replace("${HARNESS_CORE}", HARNESS_CORE_TEXT)
        : src;
}

/** The isolate's own assembly, out of the page it ships in. */
function isolateDocument(code: string): string {
    const page = read("isolate/index.html");
    const parts = ["hasOpenTag", "leadingDoctype", "assembleDocument"];
    const source = parts.map((name) => extractFunction(page, name)).join("\n");
    const block =
        '<meta http-equiv="Content-Security-Policy" content="x"><script>$alea = {}</script>';
    return new Function("code", "block", `${source}\nreturn assembleDocument(code, block);`)(
        code,
        block,
    );
}

/**
 * A meta policy covers what the parser reaches after it, so on every surface
 * nothing of the artist's may come first: only the doctype their source opens
 * with, then our head.
 */
function auditDocuments() {
    console.log("\nThe document a piece runs in (§10)\n");

    const surfaces: [string, (code: string) => string][] = [
        ["isolate", isolateDocument],
        ["renderer", (code) => rendererDocument({ code, seed: "op" })],
        ["embed", (code) => embedDocument({ code, seed: "op" })],
    ];
    const art = "<script>art()</script>";
    // [what it is, the source, the doctype that leads the document]
    const sources: [string, string, string][] = [
        ["a full document", `<!DOCTYPE html>\n<html><head>${art}</head></html>`, "<!DOCTYPE html>"],
        ["a document with no doctype", `<html><head>${art}</head></html>`, ""],
        ["<html> with no <head>", `<!doctype html><html>${art}</html>`, "<!doctype html>"],
        [
            "a comment ahead of the doctype",
            `<!-- a --> <!doctype html><html>${art}`,
            "<!doctype html>",
        ],
        ["a script ahead of <head>", `${art}<head></head><body></body>`, ""],
        ["<head> in a comment", `<!-- <head> -->${art}`, ""],
        [
            "<head> in a comment ahead of <html>",
            `<!doctype html><!-- <head> --><html><head>${art}</head></html>`,
            "<!doctype html>",
        ],
        ["a tag inside the doctype", `<!doctype html "<head>">${art}`, '<!doctype html "<head>'],
        ["a fragment", `<canvas></canvas>${art}`, "<!doctype html>"],
        ["<header> and no <head>", `<body><header>t</header>${art}</body>`, "<!doctype html>"],
    ];

    for (const [name, build] of surfaces) {
        for (const [what, source, doctype] of sources) {
            const doc = build(source);
            const policy = doc.indexOf('<meta http-equiv="Content-Security-Policy"');
            const lead = doc.slice(0, policy).replace('<meta charset="utf-8">', "").trim();
            check(
                `${name}: the policy leads ${what}, and the source follows whole`,
                policy > 0 &&
                    lead === `${doctype}<html><head>` &&
                    doc.lastIndexOf(source) > doc.indexOf("$alea ="),
                `the document opens ${JSON.stringify(doc.slice(0, 80))}`,
            );
        }
    }
}

function auditHarnesses() {
    console.log("\nThe render harness (§7)\n");

    {
        const seed = "aleatory-conformance-fixed-seed";
        const reference = firstDraws(effectiveSource(HARNESSES[0]), seed, 5);
        for (const h of HARNESSES) {
            const draws = firstDraws(effectiveSource(h), seed, 5);
            check(
                `${h.name}: draws the same numbers from one seed as ${HARNESSES[0].name}`,
                JSON.stringify(draws) === JSON.stringify(reference),
                `got ${JSON.stringify(draws)}, expected ${JSON.stringify(reference)} — a template, the ` +
                    "isolate and the renderer have to agree, not just use the same constants",
            );
        }
    }

    for (const h of HARNESSES) {
        const src = effectiveSource(h);

        const missing = SURFACE.filter((m) => !new RegExp(`\\b${m}\\s*:`).test(src));
        check(
            `${h.name}: installs the whole $alea surface`,
            missing.length === 0,
            `missing ${missing.join(", ")}`,
        );

        // The seeded stream is required of everything. Without it a piece
        // that reaches for Math.random looks random locally and renders
        // deterministically, and the artist finds out after publishing.
        check(
            `${h.name}: replaces Math.random with the seeded stream`,
            /Math\.random\s*=/.test(src),
        );

        // The clock belongs to capture. A renderer freezes it so two captures
        // of one seed agree. A viewer and a dev harness let it run, because an
        // animated piece reads it to know how far through it is and a frozen
        // clock leaves it on its first frame.
        const freezes =
            /RealDate\s*=\s*Date/.test(src) &&
            /static now\(\)/.test(src) &&
            /performance\.now\s*=\s*function/.test(src);
        check(
            h.renderer
                ? `${h.name}: can freeze the clock for a capture`
                : `${h.name}: leaves the clock running`,
            h.renderer ? freezes : !freezes,
            h.renderer
                ? "two captures of one seed have to agree"
                : "a frozen clock shows an animated piece's first frame and nothing after it",
        );

        // The seed is a base58 operation hash. parseInt of it in base 16 is
        // NaN, an unsigned shift coerces that to 0, and every piece draws the
        // same thing.
        check(
            `${h.name}: never parses the seed as a number`,
            !/parseInt\s*\(\s*(seed|hash)/.test(src),
        );

        // A template that writes `alea.` must have bound it, by assignment or
        // as a lifecycle argument. Unbound is a ReferenceError at the moment the
        // piece would have signalled, so the capture is a blank frame.
        if (!h.renderer) {
            const usesShort = /(?<![$\w.])alea\s*\./.test(src);
            const binds =
                /\b(?:var|let|const)\s+alea\s*=/.test(src) ||
                /function\s*\(\s*alea\s*\)/.test(src) ||
                /\(\s*alea\s*\)\s*(?:=>|\{)/.test(src);
            check(
                `${h.name}: binds alea before using it`,
                !usesShort || binds,
                "alea. is written but never assigned or received",
            );
        }

        // One PRNG across all of them, or a seed pinned locally draws
        // something else on chain.
        check(
            `${h.name}: uses the same xmur3 seeding`,
            src.includes("1779033703") && src.includes("3432918353"),
        );
        check(
            `${h.name}: uses the same sfc32 stream`,
            src.includes("2246822507") && src.includes("3266489909"),
        );
    }
}

/** §1, declared libraries: the same rules on both sides of the wire. */
function auditLibraries() {
    console.log("\nDeclared libraries (§1)\n");

    for (const coordinate of SUGGESTED) {
        check(`${coordinate} parses as a coordinate`, specFor(coordinate) !== null);
    }
    check("a version is required", specFor("p5") === null);
    check("a scoped package parses", specFor("@scope/pkg@1.0.0") !== null);
    check("a file may be named", specFor("d3@7.9.0/dist/d3.min.js") !== null);

    const studio = read("src/lib/runtimes.ts");
    const renderer = read("provider/libraries.mts");
    const proxy = read("src/app/api/dep/route.ts");

    check("the studio verifies before it uses a library", /hash\s*!==\s*spec\.hash/.test(studio));
    check(
        "the renderer verifies before it uses a library",
        /blake2bHex/.test(renderer) && /hash/.test(renderer),
    );
    check("the proxy verifies before it serves a library", /got\s*!==\s*hash/.test(proxy));
    check("the proxy refuses to serve without a hash", /HASH\.test\(hash\)/.test(proxy));

    // Both sides reach the same mirrors, so a library that resolves for the
    // studio resolves for anyone rendering the piece later.
    for (const mirror of ["unpkg.com", "cdn.jsdelivr.net"]) {
        check(`the renderer can reach ${mirror}`, renderer.includes(mirror));
        check(`the proxy can reach ${mirror}`, proxy.includes(mirror));
    }

    check(
        "the browser never reaches a mirror itself",
        !/unpkg\.com|cdn\.jsdelivr\.net\/npm/.test(studio),
        "connect-src is 'self'; a CDN in the page is a third party watching visitors",
    );

    // The other half of §1. Everything above checks that a library is verified
    // before it runs; these check that the record a renderer verifies against
    // says what the document said. That half went unchecked, and for a while
    // the record came from the kind catalog and only p5 could ever be right.
    const publish = read("src/lib/publish.ts");
    const deploy = read("src/components/studio/DeployForm.tsx");

    check("the record is built from the document", /recordFor\(\s*draft\.html/.test(publish));
    check(
        "the record is not built from the kind catalog",
        !/getKind\([^)]*\)\.(deps|suggests)/.test(publish),
        "a kind selects a harness; only the document declares libraries",
    );
    check(
        "publishing stops when a declaration cannot be recorded",
        /if\s*\(!record\.ok\)/.test(publish),
        "the record has no setter, so a wrong one is a generator nobody can render",
    );
    // A generator past the operation ceiling. The contract grew `append_code`
    // and `seal_code`, a factory carrying them was deployed, and for a while
    // nothing in the app called either: every large generator still went to a
    // pointer, off chain, which is the thing they were added to prevent.
    const ops = read("src/lib/ops.ts");
    check(
        "the app can write code in chunks",
        /"append_code"/.test(ops) && /"seal_code"/.test(ops),
        "the entrypoints exist on chain; they are only useful if something calls them",
    );
    check(
        "publishing walks a large generator on chain",
        /uploadCode\(/.test(publish),
        "past one operation the art still belongs in storage, a chunk at a time",
    );
    check(
        "an unfinished upload is remembered",
        /pendingUpload/.test(publish) && /pendingUpload/.test(read("src/lib/draft.ts")),
        "code is append-only and an unsealed generator cannot mint, so it has to be finishable",
    );
    check(
        "a resumed upload checks what is already on chain is its own prefix",
        /startsWith\(\s*(current|state)\.hex/.test(publish),
        "appending to a different draft's bytes cannot be undone",
    );

    // TzKT ignores query parameters it does not support instead of refusing
    // them. `/operations/originations?hash=` returned the whole table, and the
    // first row of it was offered an artist's chunks: an unrelated counter
    // contract. The endpoint that carries a hash is `/operations/{hash}`.
    check(
        "the originated generator is read from the operation group",
        /\/v1\/operations\/\$\{hash\}/.test(ops) && !/operations\/originations\?hash=/.test(ops),
        "originations has no hash filter, and an ignored filter returns everything",
    );
    check(
        "nothing is appended before the address is confirmed as ours",
        /isOurGenerator\(/.test(publish) && /allFactories\(\)\)\.includes\(creator\)/.test(ops),
        "append_code takes bytes and a signature, and the wrong contract keeps both",
    );
    // The agent-facing copies drift silently: nothing imports them, so a change
    // to how publishing works leaves them stating the old rule to whoever asks.
    // They told agents a generator had to fit in one operation long after that
    // stopped being true.
    for (const path of [
        "public/skill/SKILL.md",
        "public/skill/aleatory-generator/SKILL.md",
        "public/skill/aleatory-interface/SKILL.md",
        "public/llms.txt",
    ]) {
        const text = read(path);
        // Asserted positively. The stale versions of these files each said the
        // wrong thing in different words, so looking for the wrong phrasing
        // caught only some of them; requiring the right one catches an
        // omission too.
        check(
            `${path} describes how a large generator reaches the chain`,
            /append_code|a chunk at a time/.test(text),
            "storage is not capped, and a file saying otherwise sends agents to a pointer",
        );
    }

    // Same argument, for the same files. One artist per generator was true
    // for long enough that every one of these states it somewhere, and a copy
    // still saying it tells an agent to read `creators[0]` as the answer.
    for (const path of ["public/skill/SKILL.md", "public/skill/aleatory-interface/SKILL.md"]) {
        check(
            `${path} says a generator can have more than one artist`,
            /accept_collaboration|collab\.shares/.test(read(path)),
            "credit is a list, and a file saying otherwise misattributes the work",
        );
    }

    // The fee floor was worked out separately in the app, the provider, the
    // admin console and two deploy scripts, and got a different answer each
    // time. One of them under-paid and the operation sat refused in the
    // mempool, which nothing downstream can see.
    for (const path of [
        "src/lib/ops.ts",
        "provider/provider.mts",
        "contract/deploy.ts",
        "contract/deploy-collection.ts",
    ]) {
        const text = read(path);
        check(
            `${path} takes the fee floor from one place`,
            /feeFor\(/.test(text) && !/100 \+ Math\.ceil\(/.test(text),
            "a fee computed locally is one that drifts from the rule",
        );
        check(
            `${path} declares a fee on every operation it sends`,
            !/\.send\(\)/.test(text),
            "an estimated fee is refused on this chain, silently",
        );
    }

    // The isolate runs under `connect-src 'none'` and a `script-src` naming no
    // host, so it can neither fetch a library nor load one by URL. Whatever
    // mounts it has to resolve the declarations and hand over the source.
    // Every frame that did not was a generator drawing without its libraries:
    // the studio's cover was one, and the piece page was another that
    // outlived the fix.
    const mounts = globSync("src/**/*.tsx").filter(
        (f) => /<IsolateFrame/.test(read(f)) && !f.endsWith("IsolateFrame.tsx"),
    );
    check("every isolate mount was found", mounts.length >= 3, mounts.join(", "));
    for (const f of mounts) {
        check(`${f} hands the isolate its libraries`, /deps=\{/.test(read(f)));
    }

    check(
        "the cover is captured with the libraries the document declares",
        /<CoverPicker[\s\S]{0,400}?deps=/.test(deploy),
        "a p5 cover drawn without p5 is a blank frame pinned as displayUri",
    );

    check(
        "the renderer checks the source against code_hash",
        /verifySource\(/.test(read("provider/provider.mts")) &&
            /createHash\("sha256"\)/.test(read("provider/provider.mts")),
        "art.code_hash is republished into the token, so it has to mean something",
    );
    check(
        "the viewer checks it too",
        /sourceMatches\(/.test(read("src/lib/piece.ts")),
        "§10 is §9 steps 2 to 6, and step 2 is the check",
    );

    for (const path of ["src/lib/publish.ts", "contract/deploy-collection.ts"]) {
        const source = read(path);
        check(
            `${path} declares ALEATORY-001 conformance`,
            !/interfaces:\s*\[[^\]]*\]/.test(source) ||
                /interfaces:\s*\[[^\]]*"ALEATORY-001"/.test(source),
            "an indexer finds a generator by the interfaces it names",
        );
    }
}

/** The documentation, against what is actually declarable. */
function auditDocs() {
    console.log("\nDocumentation (§1)\n");

    const doc = read("docs/libraries.md");
    check(
        "libraries.md says any npm package can be declared",
        /any package on npm|any npm package/i.test(doc),
        "the doc must not describe a limit the code does not have",
    );
    check(
        "libraries.md does not describe a list of allowed libraries",
        !/not in the catalog/i.test(doc),
    );

    // The membership test, read from the contract that enforces it. A spec
    // naming fewer views than `register` asks for describes a provider that
    // register rejects with NOT_A_PROVIDER.
    {
        const contract = read("contract/aleatory.py");
        const register = contract.slice(
            contract.indexOf("def register(self, provider)"),
            contract.indexOf("def deregister(self, provider)"),
        );
        const required = [...register.matchAll(/sp\.view\(\s*\n?\s*"([a-z_]+)"/g)].map((m) => m[1]);

        check("register asks for views at all", required.length > 0, "parser found none");

        for (const doc of ["docs/interface.md", "docs/provider.md"]) {
            const text = read(doc);
            for (const view of required) {
                check(
                    `${doc} names ${view}, which register requires`,
                    text.includes(view),
                    "a provider built from this document would fail to register",
                );
            }
        }
    }

    check(
        "the kit server resolves whatever is declared",
        /cdn\.jsdelivr\.net/.test(read("scripts/kit/serve.mjs")),
    );
}

/** §7 conformance, and §5: a piece must not reach the network while rendering. */
function auditIsolation() {
    console.log("\nIsolation (§5, §7)\n");

    const isolate = read("isolate/index.html");
    check(
        "the isolate forbids the network structurally",
        /connect-src\s+'none'/.test(isolate),
        "the CSP is the control; the JS overrides are only reporting",
    );

    const spec = read("docs/interface.md");
    check(
        "the spec still says what this suite is checking",
        spec.includes("$alea.ready()") &&
            spec.includes("Math.random") &&
            spec.includes("clock is frozen"),
        "docs/interface.md changed shape; this suite may be checking the wrong thing",
    );

    // The exact shape of a real bug: CFG.timeout used to be hardcoded to 8000
    // in run()'s own config object, which always won over the harness's
    // `CFG.timeout || 20000` fallback below it, since 8000 is truthy. Changing
    // the fallback's default alone did nothing — this checks the two actually
    // agree by executing them together, not by reading either in isolation.
    const configMatch = isolate.match(/var config = JSON\.stringify\(\{([\s\S]*?)\}\)\./);
    const fallbackMatch = isolate.match(/CFG\.timeout \|\| (\d+)/);
    check(
        "run()'s own config and the harness's timeout fallback are found",
        Boolean(configMatch && fallbackMatch),
        "isolate/index.html's shape changed; this check needs updating to match",
    );
    if (configMatch && fallbackMatch) {
        const configSrc = configMatch[1];
        const fallbackDefault = Number(fallbackMatch[1]);
        // A literal value here would always win over the harness's own
        // default, exactly like `timeout: 8000` did.
        const code = `var seed="s",params={},paramsSchema=[],wantImage=false,freezeClock=true,maxDpr=undefined;
            var config = JSON.parse(JSON.stringify({${configSrc}}));
            var CFG = config;
            return CFG.timeout || ${fallbackDefault};`;
        const effective = new Function(code)() as number;
        check(
            `isolate's effective capture timeout is the harness's own default (${fallbackDefault}ms), not a hardcoded override`,
            effective === fallbackDefault,
            `got ${effective} — something in run()'s own config is still setting timeout directly`,
        );
    }
}

console.log("ALEATORY-001 conformance");
auditHarnesses();
auditDocuments();
auditLibraries();
auditDocs();
auditIsolation();

console.log(
    failures === 0
        ? "\nEvery implementation agrees with the standard.\n"
        : `\n${failures} conformance failure(s).\n`,
);
process.exit(failures === 0 ? 0 : 1);
