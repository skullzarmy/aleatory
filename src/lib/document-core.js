/**
 * Where a renderer's own block goes in the document a piece runs in: ahead of
 * every byte of the artist's source, on every surface. A meta policy covers
 * only what the parser reaches after it, and the harness has to be installed
 * before the first script.
 *
 * Shared by provider/render.mts, which imports it, and isolate/build.mjs, which
 * inlines it into the page. `embed` publishes on its own and carries the same
 * rules in embed/src/core/document.ts; conformance.test.ts compares the three.
 *
 * Inlined into a script element, so this file never spells out a comment
 * opener or a script tag: together they stop the parser finding the end of the
 * script it is in.
 */

/** Whether the source has this opening tag. `<header>` is not `<head>`. */
function hasOpenTag(html, name) {
  var lower = html.toLowerCase();
  var tag = "<" + name;
  var at = lower.indexOf(tag);
  while (at !== -1) {
    if (" \t\n\f\r/>".indexOf(lower.charAt(at + tag.length) || "x") !== -1) return true;
    at = lower.indexOf(tag, at + 1);
  }
  return false;
}

/** The doctype a source opens with, past whitespace and comments, or "". */
function leadingDoctype(html) {
  var at = 0;
  for (;;) {
    while (at < html.length && html.charAt(at).trim() === "") at++;
    if (html.substr(at, 4) !== "<!" + "--") break;
    var end = html.indexOf("--" + ">", at + 4);
    if (end === -1) return "";
    at = end + 3;
  }
  if (html.substr(at, 9).toLowerCase() !== "<!doctype") return "";
  var close = html.indexOf(">", at);
  return close === -1 ? "" : html.slice(at, close + 1);
}

/**
 * The renderer's block, then the source whole and unmodified.
 *
 * A source with its own `<html>` or `<head>` goes inside our open head. The
 * parser merges its `<html>` attributes into ours, skips the second doctype and
 * `<head>` tag, and reads on, so the tree is the one the artist wrote. The
 * doctype moves to the front because it only counts there, and a source without
 * one keeps the quirks mode it was drawn in.
 */
export function assembleDocument(code, injected) {
  if (hasOpenTag(code, "head") || hasOpenTag(code, "html")) {
    return leadingDoctype(code) + "<html><head>\n" + injected + "\n" + code;
  }
  return "<!doctype html><html><head>\n" + injected + "\n</head><body>\n" + code + "\n</body></html>";
}
