#!/usr/bin/env node
/* De brug tussen DoDay in de browser en de MCP-server.

   Een klein HTTP-servertje op 127.0.0.1 (alleen bereikbaar vanaf deze computer). De pagina
   stuurt haar takenlijst en krijgt de samengevoegde lijst terug; zo komen taken die Claude
   toevoegt of afvinkt in de browser terecht, en ziet Claude wat je in de browser doet.

   Start automatisch mee met de MCP-server; los starten kan ook: `node mcp/brug.js`.
   Instellingen via omgevingsvariabelen:
     DODAY_POORT     poort (standaard 47730)
     DODAY_ORIGINS   extra toegestane herkomsten (exact, bijv. http://localhost:9000), kommagescheiden

   Herkomstbeleid (wie mag via de browser alle taken lezen en schrijven):
     - https://vdkolk.github.io (de gepubliceerde DoDay);
     - http://localhost:P en http://127.0.0.1:P, alleen voor de poorten P van gangbare lokale
       ontwikkelservers: 8000, 8080, 8765, 5500, 4173, 5173, 3000;
     - alles wat in DODAY_ORIGINS staat.
   Andere lokale poorten (bijv. een willekeurige andere lokale webapp) krijgen 403.

   Koppelcode: /api/data en /api/sync werken alleen met de header X-DoDay-Code (zie koppelcode() in
   opslag.js; staat in ~/.doday/koppelcode). Een toegestane herkomst alleen is dus niet genoeg: een
   lokale ontwikkelserver of een andere site op dezelfde origin kan zonder de code niet bij je taken.
   /api/status werkt zonder code, maar zegt dan alleen of de code nodig is.

   Stempel: een hash van de inhoud van het bestand. /api/sync geeft de stempel terug die nog onder
   het slot is bepaald, dus precies hoort bij het teruggestuurde document. */

import http from "node:http";
import { leesMetStempel, wijzigMetStempel, stempel, MAP, koppelcode, codeKlopt } from "./opslag.js";
import { normaliseer, samenvoegen } from "../model.js";

export const POORT = Number(process.env.DODAY_POORT) || 47730;
const VERSIE = "2"; // 2: koppelcode verplicht
const MAX_BODY = 5 * 1024 * 1024;

const LOKALE_POORTEN = [8000, 8080, 8765, 5500, 4173, 5173, 3000];
const vasteOrigins = new Set([
  "https://vdkolk.github.io",
  ...LOKALE_POORTEN.flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]),
  ...(process.env.DODAY_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean),
]);
const toegestaan = (origin) => vasteOrigins.has(origin);

function stuur(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function leesBody(req) {
  return new Promise((ok, fout) => {
    let lengte = 0;
    const delen = [];
    req.on("data", (d) => {
      lengte += d.length;
      if (lengte > MAX_BODY) { fout(new Error("Te groot")); req.destroy(); return; }
      delen.push(d);
    });
    req.on("end", () => ok(Buffer.concat(delen).toString("utf8")));
    req.on("error", fout);
  });
}

const server = http.createServer(async (req, res) => {
  // Tegen DNS-rebinding: alleen verzoeken die echt voor 127.0.0.1/localhost bedoeld zijn.
  const host = req.headers.host || "";
  if (host !== `127.0.0.1:${POORT}` && host !== `localhost:${POORT}`) return stuur(res, 403, { fout: "Onbekende host" });

  const origin = req.headers.origin;
  if (origin) {
    if (!toegestaan(origin)) return stuur(res, 403, { fout: "Herkomst niet toegestaan" });
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-DoDay-Code");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, `http://127.0.0.1:${POORT}`);
  try {
    const gekoppeld = codeKlopt(req.headers["x-doday-code"]);
    if (req.method === "GET" && url.pathname === "/api/status") {
      if (!gekoppeld) return stuur(res, 200, { app: "doday", versie: VERSIE, code: "nodig" });
      return stuur(res, 200, { app: "doday", versie: VERSIE, code: "ok", map: MAP, stempel: stempel() });
    }
    if (!gekoppeld && url.pathname.startsWith("/api/")) return stuur(res, 401, { fout: "Koppelcode ontbreekt of klopt niet" });
    if (req.method === "GET" && url.pathname === "/api/data") {
      return stuur(res, 200, leesMetStempel());
    }
    if (req.method === "POST" && url.pathname === "/api/sync") {
      // JSON verplicht: dat dwingt bij andere sites een CORS-voorcontrole af (geen stille POST).
      if (!(req.headers["content-type"] || "").startsWith("application/json")) return stuur(res, 415, { fout: "Alleen JSON" });
      const binnen = normaliseer(JSON.parse(await leesBody(req)));
      const { document, stempel: st } = wijzigMetStempel((doc) => {
        const samen = samenvoegen(doc, binnen);
        doc.categorieen = samen.categorieen;
        doc.secties = samen.secties;
        doc.personen = samen.personen;
        doc.taken = samen.taken;
      });
      return stuur(res, 200, { stempel: st, document });
    }
    return stuur(res, 404, { fout: "Niet gevonden" });
  } catch (e) {
    return stuur(res, 400, { fout: e.message });
  }
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    // Er draait al een brug (bijv. van een andere Claude-sessie): prima, die doet het werk.
    process.exit(0);
  }
  process.stderr.write(`DoDay-brug: ${e.message}\n`);
  process.exit(1);
});

koppelcode(); // aanmaken als hij er nog niet is
server.listen(POORT, "127.0.0.1", () => {
  process.stderr.write(`DoDay-brug luistert op http://127.0.0.1:${POORT} (map: ${MAP})\n`);
});
