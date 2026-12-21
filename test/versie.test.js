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

test("elke module die de app laadt, staat in de offline-cache en wordt bij een nieuwe versie vers opgehaald", () => {
  const app = lees("app.js");
  const sw = lees("sw.js");
  const vers = app.match(/const APP_BESTANDEN = \[([^\]]+)\]/)[1];
  const modules = new Set();
  const zoek = (bestand) => {
    for (const [, m] of lees(bestand).matchAll(/^import [^;]*? from "\.\/([^"]+)";/gm)) {
      if (modules.has(m)) continue;
      modules.add(m);
      zoek(m);
    }
  };
  zoek("app.js");
  assert.ok(modules.size >= 5, "app.js importeert modules");
  for (const m of modules) {
    assert.ok(sw.includes(`"${m}"`), `${m} ontbreekt in de precache van sw.js`);
    assert.ok(vers.includes(`"${m}"`), `${m} ontbreekt in APP_BESTANDEN in app.js`);
  }
});
