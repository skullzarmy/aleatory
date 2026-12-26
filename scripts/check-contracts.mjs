/**
 * Claims the documentation makes about the contracts, against the contracts.
 * Prose about code drifts silently and reads fine while it does, so the counts
 * and the names are checked rather than proofread.
 */

import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const source = ["contract/aleatory.py", "contract/marketplace.py", "contract/stamp_card.py"]
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");

const classes = [...source.matchAll(/class Aleatory(\w+)\s*\(/g)].map((m) => m[1]);

/**
 * Entrypoints per contract, not pooled across all of them. Pooled, a doc could
 * claim the generator has `set_metadata` and pass on the provider's, which is
 * how a comment promising an entrypoint the generator did not have survived.
 */
const byContract = new Map();
{
    const bounds = [...source.matchAll(/class Aleatory(\w+)\s*\(/g)];
    for (const [i, m] of bounds.entries()) {
        const body = source.slice(m.index, bounds[i + 1]?.index ?? source.length);
        byContract.set(
            m[1],
            new Set([...body.matchAll(/def\s+([a-z_]+)\s*\(self/g)].map((d) => d[1])),
        );
    }
}
const entrypoints = new Set([...byContract.values()].flatMap((s) => [...s]));

const WORDS = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
];
const docs = execSync("git ls-files '*.md'", { encoding: "utf8" }).trim().split("\n");

let bad = 0;

for (const doc of docs) {
    const text = readFileSync(doc, "utf8");

    // "Seven contracts" / "7 contracts"
    for (const m of text.matchAll(/\b([A-Za-z]+|\d+)\s+contracts\b/g)) {
        const raw = m[1].toLowerCase();
        const n = /^\d+$/.test(raw) ? Number(raw) : WORDS.indexOf(raw);
        if (n < 0) continue;
        if (n !== classes.length) {
            bad++;
            console.log(`COUNT   ${doc}: says ${m[0]}, there are ${classes.length}`);
        }
    }

    // Entrypoints named in backticks that no contract defines.
    for (const m of text.matchAll(/`([a-z][a-z0-9_]{3,30})\(\)?`/g)) {
        const name = m[1];
        if (!/_/.test(name)) continue; // single words are usually prose
        if (entrypoints.has(name)) continue;
        if (/^(npm|node|npx)/.test(name)) continue;
        bad++;
        console.log(`ENTRYPOINT ${doc}: \`${name}\` is not defined in any contract`);
    }
}

// Runtime kinds, from src/lib/kinds.ts, which is the catalog on its own.
{
    const catalog = readFileSync("src/lib/kinds.ts", "utf8");
    const kinds = [...catalog.matchAll(/kindId:\s*(\d+),\s*\n\s*name:\s*"([a-z]+)"/g)].map((m) => ({
        id: m[1],
        name: m[2],
    }));

    // The regex above is the only link between this check and the catalog, so a
    // catalog it cannot read is a broken check, not a passing one.
    if (kinds.length === 0) {
        console.log("KIND    src/lib/kinds.ts: no runtime kinds could be read");
        bad++;
    }

    const arch = readFileSync("docs/architecture.md", "utf8");
    for (const k of kinds) {
        if (!new RegExp(`\\|\\s*${k.id}\\s*\\|\\s*\`${k.name}\``).test(arch)) {
            bad++;
            console.log(`KIND    docs/architecture.md: no row for kind ${k.id} \`${k.name}\``);
        }
    }

    // And nothing invented: that table is the only place a kind name is a
    // claim about what exists.
    for (const m of arch.matchAll(/\|\s*\d+\s*\|\s*`([a-z]+)`/g)) {
        if (!kinds.some((k) => k.name === m[1])) {
            bad++;
            console.log(`KIND    docs/architecture.md: \`${m[1]}\` is not a runtime kind`);
        }
    }
}

// Storage the deploy script builds, against the storage the contract declares.
//
// Taquito encodes an origination by walking the contract's own storage schema
// and taking the keys it finds, so a field the contract dropped stays in
// deploy.ts and is discarded in silence while the deploy succeeds.
{
    const deploy = readFileSync("contract/deploy.ts", "utf8");
    for (const [name, cls] of [
        ["marketplace", "AleatoryMarketplace"],
        ["registry", "AleatoryRegistry"],
        ["router", "AleatoryRouter"],
        ["factory", "AleatoryFactory"],
        ["resolver", "AleatoryResolver"],
        ["provider", "AleatoryProvider"],
    ]) {
        const at = deploy.indexOf(`case '${name}':`);
        if (at === -1) continue;

        // Only this arm's storage object, bounded by its own `return {` and the
        // brace that closes it, so no nested value or later arm is read as one
        // of this contract's fields.
        const arm = deploy.slice(at + 1);
        const nextCase = arm.search(/^\s*case '/m);
        const lines = (nextCase === -1 ? arm : arm.slice(0, nextCase)).split("\n");
        // A one-line `return { ... }` arm has nothing to check this way, and
        // looking past it would read the following arm's fields.
        const opens = lines.findIndex((l) => /^\s*return \{\s*$/.test(l));
        if (opens === -1) continue;
        const indent = lines[opens].match(/^\s*/)[0];
        const closes = lines.findIndex((l, i) => i > opens && l === `${indent}}`);
        if (closes === -1) continue;

        const built = lines
            .slice(opens + 1, closes)
            .filter((l) => l.startsWith(`${indent}  `) && !l.startsWith(`${indent}   `))
            .map((l) => /^\s*([a-z_][a-z0-9_]*):/.exec(l)?.[1])
            .filter(Boolean);
        if (built.length === 0) continue;

        // The contract's own storage fields, from its sp.Contract __init__.
        const body = source.slice(source.indexOf(`class ${cls}(`));
        const init = body.slice(0, body.indexOf("\n    @sp."));
        const declared = new Set(
            [...init.matchAll(/self\.data\.([a-z_][a-z0-9_]*)\s*=/g)].map((m) => m[1]),
        );
        if (declared.size === 0) continue;

        for (const field of built) {
            if (declared.has(field)) continue;
            bad++;
            console.log(
                `STORAGE contract/deploy.ts: ${name} builds \`${field}\`, which ${cls} does not declare`,
            );
        }
    }
}

console.log(
    bad === 0
        ? `the docs agree with the contracts (${classes.length}: ${classes.join(", ")})`
        : `\n${bad} disagreement(s)`,
);
process.exit(bad === 0 ? 0 : 1);
