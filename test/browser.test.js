/* Rooktest van de app in een echte (headless) browser.
   - Altijd een eigen Chrome: eigen tijdelijk profiel, debugpoort 0, en een controle dat het HeadlessChrome is.
   - De echte brug (127.0.0.1:47730) is geblokkeerd, zodat de test nooit aan echte taken komt.
   - Geen Chrome gevonden (of geen WebSocket in deze Node)? Dan wordt de test overgeslagen.
   Chrome kiezen: CHROME=/pad/naar/chrome. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leegDocument, maakCategorie, maakTaak, maakPersoon, KLEUREN } from "../model.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function vindChrome() {
  const kandidaten = [process.env.CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].filter(Boolean);
  for (const k of kandidaten) if (fs.existsSync(k)) return k;
  for (const naam of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    try { return execFileSync("which", [naam], { encoding: "utf8" }).trim(); } catch {}
  }
  return null;
}
const CHROME = vindChrome();
const overslaan = !CHROME ? "geen Chrome gevonden" : typeof WebSocket === "undefined" ? "Node zonder WebSocket" : false;

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
function startServer() {
  const server = http.createServer((req, res) => {
    const pad = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const bestand = path.join(ROOT, pad.endsWith("/") ? pad + "index.html" : pad);
    if (!bestand.startsWith(ROOT + path.sep) || !fs.existsSync(bestand) || fs.statSync(bestand).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(bestand)] || "application/octet-stream", "Cache-Control": "no-store" });
    fs.createReadStream(bestand).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

const wacht = (ms) => new Promise((r) => setTimeout(r, ms));

async function startBrowser(map) {
  const args = ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${map}`, "--no-first-run", "--no-default-browser-check", "--window-size=1440,900", "about:blank"];
  if (process.env.CI) args.push("--no-sandbox");
  const proces = spawn(CHROME, args, { stdio: "ignore" });
  let poort;
  for (let i = 0; i < 300 && !poort; i++) { // tot 30 s: Chrome start op een GitHub-runner soms traag
    try { poort = Number(fs.readFileSync(path.join(map, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {}
    if (!poort) await wacht(100);
  }
  if (!poort) { proces.kill("SIGKILL"); throw new Error("Chrome start niet binnen 30 s"); }
  const versie = await (await fetch(`http://127.0.0.1:${poort}/json/version`)).json();
  if (!/HeadlessChrome/.test(versie["User-Agent"] + versie.Browser)) { proces.kill("SIGKILL"); throw new Error("Dit is niet onze headless Chrome"); }
  const doel = (await (await fetch(`http://127.0.0.1:${poort}/json`)).json()).find((x) => x.type === "page");
  const ws = new WebSocket(doel.webSocketDebuggerUrl);
  await new Promise((ok, nee) => { ws.addEventListener("open", ok); ws.addEventListener("error", nee); });
  let n = 0;
  const wachtend = new Map();
  const fouten = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { wachtend.get(m.id)?.(m); wachtend.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") fouten.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") fouten.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  });
  const cdp = (method, params = {}) => new Promise((ok) => { const id = ++n; wachtend.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expr) => {
    const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(`${expr.slice(0, 100)} → ${r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text}`);
    return r.result.result.value;
  };
  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await cdp("Network.enable");
  await cdp("Network.setBlockedURLs", { urls: ["*127.0.0.1:47730*", "*localhost:47730*"] });
  return { cdp, ev, fouten, stop: () => { try { ws.close(); } catch {} proces.kill("SIGKILL"); } };
}

/* Wacht tot een voorwaarde in de pagina waar is (in plaats van vaste pauzes). */
async function totDat(ev, expr, ms = 5000) {
  const eind = Date.now() + ms;
  for (;;) {
    if (await ev(expr).catch(() => false)) return;
    if (Date.now() > eind) throw new Error(`Time-out: ${expr}`);
    await wacht(50);
  }
}

test("app in de browser: laden, Mijn taken, verbergen, sorteren, kleur per persoon, status", { skip: overslaan, timeout: 90_000 }, async () => {
  const map = fs.mkdtempSync(path.join(os.tmpdir(), "doday-browser-"));
  const server = await startServer();
  const url = `http://127.0.0.1:${server.address().port}/`;
  const appVersie = JSON.parse(fs.readFileSync(path.join(ROOT, "versie.json"), "utf8")).versie;
  let b;
  try {
    b = await startBrowser(map);
    const { cdp, ev } = b;
    // Testgegevens: twee categorieën, drie taken met een vaste aanmaakvolgorde, één persoon.
    const doc = leegDocument();
    const werk = maakCategorie(doc, "Werk");
    const lijstje = maakCategorie(doc, "Lijstje");
    const ada = maakPersoon(doc, "Ada");
    const taken = [["Zulu", werk.id, "2026-01-01T09:00:00.000Z"], ["Alfa", werk.id, "2026-01-02T09:00:00.000Z"], ["Mike", lijstje.id, "2026-01-03T09:00:00.000Z"]];
    for (const [titel, categorieId, tijd] of taken) {
      const t = maakTaak(doc, { titel, categorieId, toegewezen: titel === "Alfa" ? "Ada" : null });
      t.aangemaakt = tijd;
    }
    const af = maakTaak(doc, { titel: "Oscar", categorieId: lijstje.id });
    Object.assign(af, { status: "klaar", afgerond: new Date().toISOString() });
    // Subtaken tellen mee in "afgerond deze week"; een oude afgevinkte subtaak zonder tijdstip niet.
    // Wat Claude afrondt telt niet mee: een afgeronde Claude-taak met een afgevinkte subtaak.
    const claudeWerk = maakTaak(doc, { titel: "Door Claude", categorieId: lijstje.id, toegewezen: "Claude" });
    Object.assign(claudeWerk, { status: "klaar", afgerond: new Date().toISOString(), subtaken: [{ id: "claude01", titel: "Ook door Claude", klaar: true, afgerond: new Date().toISOString() }] });
    const lang = doc.taken.find((x) => x.titel === "Alfa");
    lang.subtaken = Array.from({ length: 30 }, (_, i) => ({ id: `lang${String(i).padStart(3, "0")}`, titel: `Stap ${i + 1}`, klaar: false }));
    const metSub = doc.taken.find((x) => x.titel === "Zulu");
    metSub.subtaken = [{ id: "sub00001", titel: "Vandaag afgevinkt", klaar: true, afgerond: new Date().toISOString() }, { id: "sub00002", titel: "Oud, zonder tijdstip", klaar: true }, { id: "sub00003", titel: "Nog open", klaar: false }];

    const laad = async () => { await cdp("Page.navigate", { url }); await totDat(ev, `!!document.querySelector(".status-knop")`, 15000); };
    await cdp("Page.navigate", { url });
    await totDat(ev, `document.readyState === "complete"`);
    await ev(`localStorage.setItem("doday-intro", ${JSON.stringify(JSON.stringify(appVersie))}); localStorage.setItem("doday-koppeling", "false"); localStorage.setItem("doday-taal", '"nl"'); true`);
    await ev(`new Promise((ok, nee) => { const r = indexedDB.open("doday", 1); r.onupgradeneeded = () => r.result.createObjectStore("data");
      r.onsuccess = () => { const tx = r.result.transaction("data", "readwrite"); tx.objectStore("data").put(${JSON.stringify(doc)}, "document"); tx.oncomplete = () => { r.result.close(); ok(true); }; tx.onerror = () => nee(tx.error); }; })`);
    await laad();

    const titels = () => ev(`[...document.querySelectorAll("#hoofdInhoud .rij-titel")].map((e) => e.textContent.trim()).join(",")`);
    const klik = (sel) => ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error("niet gevonden: " + ${JSON.stringify(sel)}); el.click(); return true; })()`);
    const kiesSortering = async (w) => { await klik(`[data-pop="sorteer"]`); await klik(`[data-actie="zet-sorteer"][data-waarde="${w}"]`); };

    // Laden: geen fouten, geen back-upregel meer linksonder, één statusknop met drie punten.
    assert.equal(await ev(`document.querySelector(".zijbalk-voet").textContent.includes("alleen in deze browser")`), false);
    assert.equal(await ev(`document.querySelectorAll(".backup-indicator, .beveiliging-indicator, .koppeling").length`), 0);
    await klik(`.status-knop`);
    await totDat(ev, `document.querySelectorAll(".status-rij").length > 0`);
    assert.deepEqual(await ev(`[...document.querySelectorAll(".status-rij")].map((r) => r.dataset.actie)`), ["koppeling", "backup", "versleuteling"]);
    assert.match(await ev(`document.querySelector(".status-knop").textContent`), /aandachtspunten/);
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });

    // Mijn taken toont alle drie; sorteren op nieuwste en oudste.
    await klik(`[data-weergave="mijn"]`);
    await totDat(ev, `document.querySelectorAll("#hoofdInhoud .rij-titel").length === 3`);
    await klik(`[data-pop="groep"]`); await klik(`[data-actie="zet-groep"][data-waarde="deadline"]`);
    await kiesSortering("nieuwste");
    assert.equal(await titels(), "Mike,Alfa,Zulu");
    await kiesSortering("oudste");
    assert.equal(await titels(), "Zulu,Alfa,Mike");
    await kiesSortering("naam");
    assert.equal(await titels(), "Alfa,Mike,Zulu");

    // Categorie verbergen in Mijn taken: weg uit Mijn taken en de telling, wel zichtbaar in de categorie zelf.
    await klik(`.cat-meer[data-id="${lijstje.id}"]`);
    await klik(`[data-actie="cat-verberg"][data-id="${lijstje.id}"]`);
    await totDat(ev, `document.querySelectorAll("#hoofdInhoud .rij-titel").length === 2`);
    assert.equal(await titels(), "Alfa,Zulu");
    assert.equal(await ev(`document.querySelector('[data-weergave="mijn"] .telling').textContent`), "2");
    assert.equal(await ev(`!!document.querySelector('[data-weergave="cat:${lijstje.id}"] .cat-verborgen')`), true);
    await klik(`[data-pop="groep"]`); await klik(`[data-actie="zet-groep"][data-waarde="categorie"]`);
    assert.equal(await ev(`document.querySelector("#hoofdInhoud").textContent.includes("Lijstje")`), false, "geen lege groep voor de verborgen categorie");
    await klik(`[data-weergave="start"]`);
    await totDat(ev, `!!document.querySelector(".start-stats")`);
    assert.match(await ev(`document.querySelector(".start-stats").textContent`), /2 taken afgerond deze week/, "afgerond werk in een verborgen categorie telt mee, en een subtaak van deze week ook; wat Claude afrondt niet");
    assert.match(await ev(`document.querySelector(".start-stats").textContent`), /2 openstaand/, "openstaande taken van een verborgen categorie niet");
    await klik(`[data-weergave="cat:${lijstje.id}"]`);
    await totDat(ev, `document.querySelectorAll("#hoofdInhoud .rij-titel").length === 1`);

    // Kleur per persoon.
    const kleur = KLEUREN[3];
    await klik(`.cat-meer[data-pop="persoon-menu"][data-id="${ada.id}"]`);
    await klik(`[data-actie="persoon-kleur"][data-kleur="${kleur}"]`);
    await totDat(ev, `getComputedStyle(document.querySelector('[data-weergave="persoon:${ada.id}"] .avatar')).backgroundColor === "rgb(219, 39, 119)"`);

    // Blijft bewaard na herladen.
    await new Promise((r) => setTimeout(r, 300));
    await laad();
    await klik(`[data-weergave="mijn"]`);
    await totDat(ev, `document.querySelectorAll("#hoofdInhoud .rij-titel").length === 2`);
    assert.equal(await ev(`getComputedStyle(document.querySelector('[data-weergave="persoon:${ada.id}"] .avatar')).backgroundColor`), "rgb(219, 39, 119)");
    const opgeslagen = await ev(`new Promise((ok) => { const r = indexedDB.open("doday"); r.onsuccess = () => { const q = r.result.transaction("data").objectStore("data").get("document"); q.onsuccess = () => ok(q.result); }; })`);
    assert.equal(opgeslagen.categorieen.find((c) => c.id === lijstje.id).verbergInMijn, true);
    assert.equal(opgeslagen.personen.find((p) => p.id === ada.id).kleur, kleur);

    // Subtaak afvinken onderin het detailpaneel: het paneel blijft op dezelfde plek staan.
    const alfaId = lang.id;
    await klik(`.rij[data-id="${alfaId}"]`);
    await totDat(ev, `!!document.querySelector('#paneel [data-sub="lang029"]')`);
    const voor = await ev(`(() => { const s = document.querySelector("#paneel .paneel-scroll"); s.scrollTop = s.scrollHeight; return s.scrollTop; })()`);
    assert.ok(voor > 200, `paneel is naar beneden gescrold (${voor})`);
    await klik(`#paneel [data-actie="sub-vink"][data-sub="lang029"]`);
    await totDat(ev, `document.querySelector('#paneel [data-sub="lang029"]').classList.contains("aan")`);
    const na = await ev(`document.querySelector("#paneel .paneel-scroll").scrollTop`);
    assert.ok(Math.abs(na - voor) <= 2, `paneel blijft staan na afvinken (${voor} → ${na})`);

    assert.deepEqual(b.fouten, [], "geen fouten in de console");
  } finally {
    // Altijd opruimen, ook als Chrome niet start: anders blijft Node op de server wachten.
    b?.stop();
    server.closeAllConnections?.();
    server.close();
    await wacht(300);
    fs.rmSync(map, { recursive: true, force: true });
  }
});
