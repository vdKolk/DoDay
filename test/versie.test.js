import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lees = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("versienummer is overal gelijk", () => {
  const app = lees("app.js").match(/const APP_VERSIE = "([^"]+)"/)[1];
  const sw = lees("sw.js").match(/const CACHE_VERSIE = "doday-([^"]+)"/)[1];
  const meta = lees("index.html").match(/<meta name="doday-versie" content="([^"]+)"/)[1];
  const json = JSON.parse(lees("versie.json")).versie;
  assert.equal(sw, app, "CACHE_VERSIE in sw.js");
  assert.equal(meta, app, "meta doday-versie in index.html");
  assert.equal(json, app, "versie.json");
});

test("index.html: CSP aanwezig en geen inline scripts", () => {
  const html = lees("index.html");
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1];
  assert.ok(csp, "CSP-meta ontbreekt");
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.match(csp, /object-src 'none'/);
  for (const [, attrs] of html.matchAll(/<script([^>]*)>/g)) assert.match(attrs, /\ssrc="/, "inline script: " + attrs);
  assert.ok(html.indexOf('name="doday-versie"') < html.indexOf('src="vooraf.js"'), "versie-meta vóór vooraf.js");
});
