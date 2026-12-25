/**
 * Bundle the stamp card's drawing into the one file its contract stores.
 *
 *   npm run build:stamp-card
 *
 * `contract/stamp-card.html` draws any card with nothing but the bytes in the
 * card's own token metadata: open the file with those bytes, in hex, after a
 * `#`. It is committed, and `contract/deploy.ts --only stampCard` originates
 * with the committed bytes, so what was reviewed is what goes on chain.
 *
 * `public/genuary/stamp-cards.png` is the collection's picture on marketplaces:
 * the sample of a full month, in that same drawing. The contract's metadata
 * names its address for good, so the file stays where it is.
 */
import { build } from "esbuild";
import sharp from "sharp";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderCard } from "../src/lib/genuary-card-art";
import { earnedStamps, sampleStampCard } from "../src/lib/genuary-stamps";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const { outputFiles } = await build({
    stdin: {
        contents: `
            import { readCardRecord, renderCard } from "./src/lib/genuary-card-art";
            document.body.innerHTML = renderCard(readCardRecord(location.hash.slice(1)));
        `,
        resolveDir: root,
    },
    bundle: true,
    minify: true,
    write: false,
    format: "iife",
    target: "es2020",
    charset: "utf8",
});

const script = outputFiles[0].text.trim();
if (script.includes("</script")) throw new Error("the bundle would end its own script tag");

const html = `<!doctype html>
<meta charset="utf-8">
<title>Genuary 2027 stamp card</title>
<style>html,body{margin:0;height:100%;background:#15171b}svg{display:block}body>svg{margin:auto;width:100vmin;height:100vmin}</style>
<body><script>${script}</script>
`;
writeFileSync(join(root, "contract/stamp-card.html"), html);
console.log(`contract/stamp-card.html, ${Buffer.byteLength(html).toLocaleString()} bytes`);

const picture = await sharp(
    Buffer.from(renderCard({ wallet: "", stamps: earnedStamps(sampleStampCard()) })),
)
    .resize(1000, 1000)
    .png({ palette: true })
    .toFile(join(root, "public/genuary/stamp-cards.png"));
console.log(`public/genuary/stamp-cards.png, ${picture.size.toLocaleString()} bytes`);
