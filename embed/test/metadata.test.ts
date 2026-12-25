import assert from "node:assert";
import { gzipSync } from "node:zlib";
import { decodeCode, MAX_GENERATOR_BYTES } from "../src/indexer/code.js";
import { extractPieceMetadata } from "../src/indexer/metadata.js";

export async function runMetadataTests() {
    console.log("Testing Metadata & Code Decoder...");

    // 1. Direct metadata object
    const meta1 = extractPieceMetadata({
        aleaSeed: "opMintHash123",
        aleaParams: JSON.stringify({ density: 100 }),
    });
    assert.strictEqual(meta1.seed, "opMintHash123");
    assert.deepStrictEqual(meta1.params, { density: 100 });

    // 2. Attributes array (Objkt / TzKT style)
    const meta2 = extractPieceMetadata({
        attributes: [
            { name: "aleaSeed", value: "opFromAttributes456" },
            { name: "param:density", value: 250 },
            { name: "Palette", value: "Neon" },
        ],
    });
    assert.strictEqual(meta2.seed, "opFromAttributes456");
    assert.strictEqual(meta2.params.density, 250);
    assert.strictEqual(meta2.features.Palette, "Neon");

    // 3. ArtifactUri query parameters fallback
    const meta3 = extractPieceMetadata({
        artifactUri: "ipfs://Qm123?seed=opQuerySeed789&p.palette=Dusk&p.density=180",
    });
    assert.strictEqual(meta3.seed, "opQuerySeed789");
    assert.strictEqual(meta3.params.palette, "Dusk");
    assert.strictEqual(meta3.params.density, 180);

    // 4. Code decoding (identity)
    const rawHtml = "<html><body>art</body></html>";
    const hex = Buffer.from(rawHtml, "utf8").toString("hex");
    const decoded = await decodeCode(hex, "identity");
    assert.strictEqual(decoded, rawHtml);

    // 5. Code decoding (gzip), up to the ceiling and not past it
    const accented = "<p>é✓</p>".repeat(20_000);
    assert.strictEqual(await decodeCode(gzipSync(accented).toString("hex"), "gzip"), accented);
    const full = " ".repeat(MAX_GENERATOR_BYTES);
    assert.strictEqual(await decodeCode(gzipSync(full).toString("hex"), "gzip"), full);
    await assert.rejects(
        decodeCode(gzipSync(`${full} `).toString("hex"), "gzip"),
        /unpacks past/,
        "source past the ceiling must be refused",
    );

    console.log("  ok: Metadata extraction and code decoder verified");
}
