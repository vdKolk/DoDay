/* Versleuteling van de takenlijst (optioneel, aan te zetten in het menu).

   Opzet (Web Crypto, werkt in de browser en in Node 20+):
   - Een willekeurige gegevenssleutel (AES-256-GCM) versleutelt het document.
   - Die gegevenssleutel wordt zelf versleuteld met een sleutel uit je wachtwoord (PBKDF2-SHA256,
     600.000 rondes, eigen zout). Dat pakketje heet hier de kluis.
   - Wachtwoord wijzigen = alleen de kluis opnieuw maken; de gegevens en open tabbladen merken er niets van.
   - Een versleutelde back-up bevat de kluis zelf, dus hij is overal te openen met het wachtwoord dat gold
     toen hij gemaakt werd.
   - Onthouden op dit apparaat: de app bewaart een niet-exporteerbare kopie van de gegevenssleutel in
     IndexedDB, zodat je het wachtwoord alleen bij het aanzetten, wijzigen en terugzetten nodig hebt.

   Opgeslagen vorm (IndexedDB en back-upbestand):
     { versleuteld: 1, kluis: { kdf, hash, rondes, zout, iv, sleutel }, iv, data }   (base64-velden) */

const subtle = globalThis.crypto.subtle;
const RONDES = 600000;
const tekst = new TextEncoder();
const lezer = new TextDecoder();

const naarB64 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const uitB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const willekeurig = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export class FoutWachtwoord extends Error {
  constructor() { super("Onjuist wachtwoord"); this.name = "FoutWachtwoord"; }
}

export const isVersleuteld = (x) => !!x && x.versleuteld === 1 && !!x.kluis && typeof x.data === "string";

async function sleutelUitWachtwoord(wachtwoord, zout, rondes) {
  const basis = await subtle.importKey("raw", tekst.encode(String(wachtwoord)), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: zout, iterations: rondes }, basis,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const importeer = (ruw) => subtle.importKey("raw", ruw, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);

/* Kluis rond een (bestaande of nieuwe) gegevenssleutel. */
export async function maakKluis(wachtwoord, gegevenssleutel = null, rondes = RONDES) {
  if (!wachtwoord || String(wachtwoord).length < 8) throw new Error("Het wachtwoord moet minstens 8 tekens hebben.");
  const sleutel = gegevenssleutel || (await subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]));
  const zout = willekeurig(16), iv = willekeurig(12);
  const kek = await sleutelUitWachtwoord(wachtwoord, zout, rondes);
  const ingepakt = await subtle.encrypt({ name: "AES-GCM", iv }, kek, await subtle.exportKey("raw", sleutel));
  return {
    kluis: { kdf: "PBKDF2", hash: "SHA-256", rondes, zout: naarB64(zout), iv: naarB64(iv), sleutel: naarB64(ingepakt) },
    sleutel,
  };
}

/* Haalt de gegevenssleutel uit de kluis; FoutWachtwoord bij een verkeerd wachtwoord. */
export async function openKluis(kluis, wachtwoord) {
  const kek = await sleutelUitWachtwoord(wachtwoord, uitB64(kluis.zout), kluis.rondes || RONDES);
  let ruw;
  try { ruw = await subtle.decrypt({ name: "AES-GCM", iv: uitB64(kluis.iv) }, kek, uitB64(kluis.sleutel)); }
  catch { throw new FoutWachtwoord(); }
  return importeer(ruw);
}

export async function versleutel(sleutel, kluis, object) {
  const iv = willekeurig(12);
  const data = await subtle.encrypt({ name: "AES-GCM", iv }, sleutel, tekst.encode(JSON.stringify(object)));
  return { versleuteld: 1, kluis, iv: naarB64(iv), data: naarB64(data) };
}

export async function ontsleutel(sleutel, envelop) {
  let ruw;
  try { ruw = await subtle.decrypt({ name: "AES-GCM", iv: uitB64(envelop.iv) }, sleutel, uitB64(envelop.data)); }
  catch { throw new FoutWachtwoord(); }
  return JSON.parse(lezer.decode(ruw));
}

/* Kopie van de gegevenssleutel die niet meer te exporteren is: zo bewaart de app hem op het apparaat. */
export const nietExporteerbaar = async (sleutel) =>
  subtle.importKey("raw", await subtle.exportKey("raw", sleutel), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
