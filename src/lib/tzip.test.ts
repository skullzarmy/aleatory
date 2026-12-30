/**
 * What a generator's `content` is missing, and what patching it adds. Both
 * ends of the same decision: `missingTzipFields` says whether the "push an
 * update" button shows, `patchTzipFields` is what it sends.
 *
 * `symbol` is deliberately absent from these checks: it belongs on the
 * per-token document (provider/metadata.test.ts), not here.
 *
 * Run: npm test
 */

import { missingTzipFields, patchCover, patchTags, patchTzipFields } from "./tzip";
import { siteUrl } from "./config";

let failures = 0;

function check(name: string, ok: boolean, detail?: string) {
    if (ok) {
        console.log(`  ok   ${name}`);
    } else {
        failures++;
        console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
    }
}

console.log("\nTZIP backfill\n");

// A generator deployed before any of this existed.
{
    const old = { name: "Old Generator", interfaces: ["TZIP-012", "TZIP-016", "ALEATORY-001"] };
    const missing = missingTzipFields(old);
    check(
        "homepage and TZIP-021 both flag on an old document",
        ["homepage", "TZIP-021"].every((f) => missing.includes(f)),
    );

    const patched = patchTzipFields(old);
    check("the patch sets homepage", patched.homepage === siteUrl());
    check(
        "the patch adds TZIP-021 to interfaces",
        Array.isArray(patched.interfaces) && patched.interfaces.includes("TZIP-021"),
    );
    check(
        "the original interfaces are kept, not replaced",
        Array.isArray(patched.interfaces) &&
            ["TZIP-012", "TZIP-016", "ALEATORY-001"].every((i) =>
                (patched.interfaces as string[]).includes(i),
            ),
    );
    check("name passes through untouched", patched.name === "Old Generator");
    check("patching reports nothing missing afterward", missingTzipFields(patched).length === 0);
    check("the patch never adds a symbol key", !("symbol" in patched));
}

// A generator deployed after this shipped.
{
    const current = {
        name: "New Generator",
        interfaces: ["TZIP-012", "TZIP-016", "TZIP-021", "ALEATORY-001"],
        homepage: siteUrl(),
    };
    check("nothing is missing", missingTzipFields(current).length === 0);
}

// Only one field gone, from editing content directly rather than a fresh deploy.
{
    const partial = {
        name: "Partial",
        interfaces: ["TZIP-012", "TZIP-016", "ALEATORY-001"],
        homepage: siteUrl(),
    };
    const missing = missingTzipFields(partial);
    check("only TZIP-021 is reported missing", missing.length === 1 && missing[0] === "TZIP-021");
}

// An artist's own value is never overwritten, even if it differs from ours.
{
    const custom = { name: "Custom", homepage: "https://example.com" };
    const patched = patchTzipFields(custom);
    check(
        "an existing homepage is kept, not overwritten",
        patched.homepage === "https://example.com",
    );
}

// An empty string is falsy, same as absent: missingTzipFields flags it, and
// patchTzipFields has to actually fill it rather than keep the empty string
// a nullish check would have let through.
{
    const empty = { name: "Empty homepage", homepage: "" };
    check("an empty homepage is reported missing", missingTzipFields(empty).includes("homepage"));
    const patched = patchTzipFields(empty);
    check("the patch replaces an empty homepage", patched.homepage === siteUrl());
    check(
        "patching an empty homepage reports nothing missing after",
        missingTzipFields(patched).length === 0,
    );
}

// `interfaces` missing or malformed is a document that predates the key,
// not a crash.
{
    const noInterfaces = { name: "No interfaces" };
    const patched = patchTzipFields(noInterfaces);
    check(
        "a document with no interfaces array gets one with just TZIP-021",
        Array.isArray(patched.interfaces) && patched.interfaces.length === 1,
    );
}

// Keys this app has no typed model for still round-trip.
{
    const withExtra = { name: "Has extras", aleaCoverSeed: "deadbeef", tags: ["a", "b"] };
    const patched = patchTzipFields(withExtra);
    check("an unmodeled field survives the patch", patched.aleaCoverSeed === "deadbeef");
    check("tags survives the patch", JSON.stringify(patched.tags) === JSON.stringify(["a", "b"]));
}

console.log("\npatchTags\n");

// Preserves every other field and leaves the original document untouched.
{
    const originalTags = ["generative", "lines"];
    const original = {
        name: "Field Study",
        description: "Ink on grid",
        homepage: siteUrl(),
        interfaces: ["TZIP-012", "TZIP-016", "TZIP-021", "ALEATORY-001"],
        aleaCoverSeed: "cafebabe",
        authors: ["tz1abc"],
        tags: originalTags,
    };
    const patched = patchTags(original, ["genuary27", "plotter"]);
    check(
        "replaces tags with the new list",
        JSON.stringify(patched.tags) === JSON.stringify(["genuary27", "plotter"]),
    );
    check(
        "leaves every other field unchanged",
        patched.name === original.name &&
            patched.description === original.description &&
            patched.homepage === original.homepage &&
            JSON.stringify(patched.interfaces) === JSON.stringify(original.interfaces) &&
            patched.aleaCoverSeed === original.aleaCoverSeed &&
            JSON.stringify(patched.authors) === JSON.stringify(original.authors),
    );
    check(
        "does not mutate the original content or its tags array",
        JSON.stringify(original.tags) === JSON.stringify(["generative", "lines"]) &&
            original.tags === originalTags &&
            patched !== original,
    );
}

// Adds tags when the original document has none.
{
    const untagged = { name: "Untitled", homepage: siteUrl() };
    const patched = patchTags(untagged, ["genuary27"]);
    check(
        "adds tags to a document without a tags field",
        JSON.stringify(patched.tags) === JSON.stringify(["genuary27"]) &&
            patched.name === "Untitled" &&
            !("tags" in untagged),
    );
}

// Applies cleanTags rules: trim, drop blanks, 32 code points, case-insensitive dedupe, cap at 10.
{
    const thirtyOnePlusEmoji = `${"a".repeat(31)}🎨`;
    const thirtyTwoPlusEmoji = `${"b".repeat(32)}🎨`;
    const trailingSpaceAtCap = `${"c".repeat(30)}  d`;
    const cleaned = patchTags({ name: "Rules" }, [
        "  Genuary27  ",
        "",
        "   ",
        "genuary27",
        "GENUARY27",
        thirtyOnePlusEmoji,
        thirtyTwoPlusEmoji,
        trailingSpaceAtCap,
        "t5",
        "t6",
        "t7",
        "t8",
        "t9",
        "t10",
        "t11",
        "t12",
    ]);
    const tags = cleaned.tags as string[];
    check("caps tags at 10", tags.length === 10, `got ${tags.length}`);
    check(
        "trims whitespace, drops blanks, and deduplicates case-insensitively keeping first casing",
        tags[0] === "Genuary27" && !tags.includes("genuary27") && !tags.includes("GENUARY27"),
    );
    check("keeps an emoji landing on code point 32 intact", tags[1] === thirtyOnePlusEmoji);
    check(
        "truncates at 32 code points without splitting a surrogate pair",
        tags[2] === "b".repeat(32),
    );
    check("trims trailing whitespace exposed by the 32 code point cut", tags[3] === "c".repeat(30));
    check(
        "keeps only the first 10 unique tags in order",
        JSON.stringify(tags.slice(4)) === JSON.stringify(["t5", "t6", "t7", "t8", "t9", "t10"]),
    );
}

// An empty list (or only blanks) clears existing tags.
{
    const tagged = { name: "Cleared", homepage: siteUrl(), tags: ["old"] };
    const cleared = patchTags(tagged, []);
    check(
        "an empty list clears tags and preserves other fields",
        Array.isArray(cleared.tags) &&
            cleared.tags.length === 0 &&
            cleared.name === "Cleared" &&
            cleared.homepage === siteUrl(),
    );
    const blankCleared = patchTags(tagged, ["", "   "]);
    check(
        "a list of blank strings clears tags",
        Array.isArray(blankCleared.tags) && blankCleared.tags.length === 0,
    );
}

console.log("\npatchCover\n");

{
    const cover = { uri: "ipfs://new", thumbUri: "ipfs://new-thumb", seed: "ooNew" };
    const original = {
        name: "Field Study",
        description: "Ink on grid",
        interfaces: ["TZIP-012", "TZIP-016"],
        authors: ["tz1abc"],
        displayUri: "ipfs://old",
        thumbnailUri: "ipfs://old-thumb",
        aleaCoverSeed: "ooOld",
        tags: ["genuary27"],
        somethingElse: { kept: [1, 2] },
    };
    const patched = patchCover(original, cover);
    check(
        "writes the picture, its thumbnail and its seed",
        patched.displayUri === cover.uri &&
            patched.thumbnailUri === cover.thumbUri &&
            patched.aleaCoverSeed === cover.seed,
    );
    const { displayUri, thumbnailUri, aleaCoverSeed, ...rest } = original;
    check(
        "leaves every other field as it was, tags and unknown ones included",
        JSON.stringify(patched) === JSON.stringify({ ...original, ...patched }) &&
            Object.entries(rest).every(([k, v]) => patched[k] === v) &&
            Object.keys(patched).length === Object.keys(original).length,
    );
    check(
        "does not mutate the original",
        original.displayUri === "ipfs://old" &&
            [displayUri, thumbnailUri, aleaCoverSeed].every(Boolean),
    );
    const bare = patchCover({ name: "Uncovered" }, cover);
    check(
        "gives a cover to a generator published without one",
        bare.displayUri === cover.uri && bare.name === "Uncovered",
    );
}

console.log(
    failures === 0 ? "\nEvery document patches cleanly.\n" : `\n${failures} check(s) failed.\n`,
);
process.exit(failures === 0 ? 0 : 1);
