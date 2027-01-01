/**
 * The published image shows however early it loads. The server's markup carries
 * the <img>, so a cached one settles before React hydrates and its load event
 * goes unheard: on a soft refresh, `complete` is all there is to go on.
 *
 * Run: npx tsx src/lib/artifact-frame.test.tsx
 */
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { act } from "react";
import { renderToString } from "react-dom/server";

const window = new Window({ url: "http://localhost/" });
Object.assign(globalThis, {
    window,
    document: window.document,
    Event: window.Event,
    HTMLElement: window.HTMLElement,
    HTMLIFrameElement: window.HTMLIFrameElement,
    IS_REACT_ACT_ENVIRONMENT: true,
});

/** What the browser says of every image on the page. */
const image = { complete: true, naturalWidth: 0 };
for (const key of ["complete", "naturalWidth"] as const)
    Object.defineProperty(window.HTMLImageElement.prototype, key, { get: () => image[key] });

async function runTests() {
    const { hydrateRoot } = await import("react-dom/client");
    const { ArtifactFrame } = await import("../components/piece/ArtifactFrame");

    const frame = (imageUrl: string) => <ArtifactFrame name="A piece" imageUrl={imageUrl} />;

    async function hydrate() {
        const host = document.createElement("div");
        host.innerHTML = renderToString(frame("/first.png"));
        const root = await act(async () => hydrateRoot(host, frame("/first.png")));
        const img = () => host.querySelector("img") as HTMLImageElement;
        return {
            img,
            show: (url: string) => act(async () => root.render(frame(url))),
            load: () => act(async () => void img().dispatchEvent(new Event("load"))),
            state: () =>
                img().classList.contains("opacity-100") && !host.querySelector(".pending-shimmer")
                    ? "shown"
                    : "loading",
        };
    }

    // Cached and already there.
    Object.assign(image, { complete: true, naturalWidth: 1024 });
    const cached = await hydrate();
    assert.equal(cached.state(), "shown", "a cached image shows at once");

    // A new image waits for its own load.
    Object.assign(image, { complete: false, naturalWidth: 0 });
    await cached.show("/second.png");
    assert.equal(cached.state(), "loading", "the next image starts over");
    await cached.load();
    assert.equal(cached.state(), "shown", "and shows once it loads");

    // Failed before hydration: asked for again on a new element.
    Object.assign(image, { complete: true, naturalWidth: 0 });
    const failed = await hydrate();
    const first = failed.img();
    assert.equal(failed.state(), "loading", "a failed image does not show");
    image.complete = false;
    await act(() => new Promise((resolve) => setTimeout(resolve, 1_600)));
    assert.notEqual(failed.img(), first, "a failed image is asked for again");
    await failed.load();
    assert.equal(failed.state(), "shown", "and shows when the retry loads");

    console.log("The picture frame shows every image that arrives.");
}

runTests().then(
    () => process.exit(0),
    (err) => {
        console.error(err);
        process.exit(1);
    },
);
