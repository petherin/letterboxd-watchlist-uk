import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../docs");
const html = fs.readFileSync(path.join(docs, "index.html"), "utf8");

test("index.html keeps a strict Content-Security-Policy and has no inline scripts", () => {
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1];
  assert.ok(csp, "CSP meta tag missing");
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /img-src https:\/\/image\.tmdb\.org;/);
  assert.match(csp, /connect-src 'self' https:\/\/api\.themoviedb\.org(;|$)/);
  assert.ok(!/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), "an inline <script> would be blocked by the CSP");
  assert.ok(!/\son[a-z]+\s*=/i.test(html), "an inline event handler would be blocked by the CSP");
});

test("the page loads one module entry point, cache-busted by the deploy", () => {
  assert.deepStrictEqual(html.match(/<script[^>]*>/g), ['<script type="module" src="js/app.js?v=__BUILD__">']);
});

test("every import of a local module is cache-busted, so phones can't mix old and new files", () => {
  for (const file of fs.readdirSync(path.join(docs, "js")).filter((f) => f.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(docs, "js", file), "utf8");
    for (const [, spec] of source.matchAll(/from "(\.[^"]+)"/g))
      assert.match(spec, /\.js\?v=__BUILD__$/, `${file} imports ${spec}`);
  }
});

test("the page never builds HTML from strings", () => {
  for (const file of fs.readdirSync(path.join(docs, "js")).filter((f) => f.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(docs, "js", file), "utf8");
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(source), file);
  }
});

test("every element the app looks up by id exists in the page", () => {
  const app = fs.readFileSync(path.join(docs, "js", "app.js"), "utf8");
  for (const [, id] of app.matchAll(/\$\("([a-z]+)"\)/g))
    assert.ok(html.includes(`id="${id}"`), `#${id} is missing from index.html`);
});
