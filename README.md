# DoDay

Takenbeheer met projecten, borden en een kalender, dat volledig in je eigen browser draait. Geen account, geen server, geen cloud. Via een kleine lokale MCP-server kan Claude taken toevoegen, oppakken en afronden.

## Functies

- **Categorieën als projecten**, elk met een **lijst**, **bord** en **kalender**, en eigen **secties**. Een categorie kun je **verbergen in Mijn taken** (via de puntjes naast de categorie): de taken staan dan niet in *Mijn taken* en in de lijsten op *Start*, alleen als je de categorie zelf opent. In *afgerond deze week* tellen ze wel mee.
- **Spreadsheet-lijst** waarin je toegewezen persoon, deadline, prioriteit en status direct in de cel aanpast.
- **Personen** bij wie een taak kan liggen: elk met een eigen weergave en een eigen kleur (via de puntjes naast de naam). Toewijzen kan via de kolom *Toegewezen* of door een taak op een persoon te slepen.
- **Statussen** *Te doen*, *Bezig*, *Wacht op input* (als je op een actie van iemand anders wacht) en *Afgerond*.
- **Detailpaneel** met beschrijving, subtaken, activiteit en reacties (van jou en van Claude). Een reactie verwijder je met het prullenbakje dat verschijnt als je eroverheen beweegt.
- **Startpagina** met je taken (binnenkort, te laat, afgerond), categorieën en wat Claude doet. *Afgerond deze week* telt taken én subtaken; DoDay onthoudt daarvoor wanneer je een subtaak afvinkt. Taken die aan Claude zijn toegewezen (en hun subtaken) tellen niet mee: dat is werk van Claude, niet van jou.
- **Sorteren** handmatig, op deadline, prioriteit, naam, of op aanmaakdatum (nieuwste of oudste eerst).
- **Status rechtsboven**: één knop die de koppeling met Claude, de back-up en de beveiliging samenvat. Groen is alles in orde; oranje noemt wat aandacht vraagt. Klik voor de details en de knoppen om het op te lossen.
- **Slepen**: binnen een sectie of naar een andere sectie, kolom of dag, en naar een categorie in de zijbalk.
- **Achtergrondfoto's** (of een eigen foto), plus lichte en donkere modus.
- **Nederlands of Engels**: kies de taal in het avatarmenu (standaard volgt DoDay de taal van je browser).
- **Sneltoetsen**: `n` nieuwe taak, `/` zoeken, `c` verwijzing voor Claude kopiëren, `Esc` sluiten.

## Waar staan mijn gegevens?

Alleen in de browser waarin je DoDay gebruikt (IndexedDB), op dat apparaat. Er gaat niets naar internet.

- **Back-up**: de statusknop rechtsboven wordt oranje zodra er wijzigingen zijn die nog niet in een back-up staan. Met één klik download je een `doday-backup-jjjj-mm-dd.json`. Terugzetten gaat via het avatarmenu, onder *Back-up terugzetten*.
- **Koppeling met Claude**: als die aan staat, staat er ook een kopie in `~/.doday/doday.json`. Die kopie is geen back-up.
- Een eigen achtergrondfoto blijft alleen in de browser en gaat niet mee in back-ups.

### Geavanceerde beveiliging (versleuteling)

Via het menu › *Geavanceerde beveiliging* zet je versleuteling aan met een wachtwoord. Zolang die uit staat, telt de statusknop rechtsboven dat als aandachtspunt.

- Je taken in de browser (IndexedDB) en je back-ups worden versleuteld met AES-256-GCM. De sleutel komt uit je wachtwoord (PBKDF2-SHA256, 600.000 rondes); zie `kluis.js`.
- Je typt het wachtwoord één keer: de browser onthoudt de sleutel op dit apparaat (niet exporteerbaar). Je hebt het weer nodig op een andere computer, bij het terugzetten van een back-up van elders en na *Nu vergrendelen*.
- Een versleutelde back-up opent met het wachtwoord dat gold toen hij gemaakt werd.
- Zonder wachtwoord zijn versleutelde gegevens niet terug te halen.
- Niet versleuteld: de kopie voor Claude in `~/.doday` (die heeft de MCP-server leesbaar nodig), een eigen achtergrondfoto en de instellingen in localStorage. Oude onversleutelde gegevens kunnen nog even in de opslagbestanden van de browser staan tot die ze opruimt.
- Bescherming tegen iemand op je ingelogde computer biedt dit niet: daar zijn je computerwachtwoord en schijfversleuteling (FileVault) voor.

## Hosten op GitHub Pages

DoDay is een statische site zonder build-stap. Zet de repository op GitHub en kies bij *Settings → Pages* de branch `main` met de map `/ (root)`. De app werkt daarna op `https://<gebruiker>.github.io/<repository>/`; deze versie staat op https://vdkolk.github.io/DoDay/ (let op de hoofdletters). Hij is te installeren als app (PWA) en werkt offline.

## Claude koppelen (MCP)

Eenmalig, met Node 20 of nieuwer. Je hoeft de code niet te downloaden: de MCP-server staat als npm-pakket naast de app.

```sh
claude mcp add doday -s user -- npx -y https://vdkolk.github.io/DoDay/doday-mcp.tgz
```

Claude Desktop (*Instellingen › Developer › Edit Config*, onder `mcpServers`):

```json
"doday": { "command": "npx", "args": ["-y", "https://vdkolk.github.io/DoDay/doday-mcp.tgz"] }
```

`npx` haalt het pakket bij elke start op, dus na een release heb je de nieuwe versie bij de volgende start van Claude. Daarvoor is wel internet nodig. Werk je met een eigen checkout, dan kan ook `node /pad/naar/doday/mcp/server.js`.

Daarna kun je in Claude Code bijvoorbeeld vragen:
- *“Zet ‘offerte nakijken’ op mijn DoDay-lijst onder Werk, deadline vrijdag.”*
- *“Pak de volgende taak uit DoDay op.”*
- *“Werk mijn Claude-taken in DoDay af.”*

Tools: `taken_lijst`, `taak_ophalen`, `taak_toevoegen`, `taak_bijwerken`, `taak_oppakken`, `taak_afronden`, `reactie_plaatsen`, `reactie_verwijderen`, `taak_verwijderen`, `categorieen_lijst`, `categorie_toevoegen`, `categorie_bijwerken`, `categorie_verwijderen`, `personen_lijst`, `persoon_toevoegen`, `persoon_bijwerken`, `persoon_verwijderen`, `koppelcode`.

**Eenmalig koppelen:** vraag Claude *“geef mijn DoDay-koppelcode”* en open de link die je krijgt in de browser waar DoDay draait. De code wordt dan ingevuld. Je kunt hem ook zelf plakken via het menu › *Koppeling met Claude*; hij staat in `~/.doday/koppelcode`.

### Eén taak aan Claude geven

- Klik op het **Claude-sterretje** bij een taak, of druk `c` als de taak open staat. DoDay kopieert dan een verwijzing met titel, details, id en een link naar het klembord. Plak die in Claude.
- Of **sleep de taak naar het Claude-venster**: de verwijzing komt daar als tekst binnen.
- Sleep je een taak op **Claude** in de zijbalk, dan wordt hij aan Claude toegewezen. Claude pakt toegewezen taken als eerste op.
- Een link `…/#taak=<id>` opent die taak direct in DoDay.

### Hoe de koppeling werkt

De MCP-server werkt op `~/.doday/doday.json` en start zo nodig een kleine **brug** (`mcp/brug.js`) op `http://127.0.0.1:47730`. De open DoDay-pagina synchroniseert elke paar seconden met die brug. Wijzigingen worden per taak samengevoegd: de nieuwste wint, en reacties gaan nooit verloren. Wat Claude doet terwijl DoDay dicht is, komt binnen zodra je de pagina weer opent.

**Beveiliging van de brug**

- De brug luistert alleen op 127.0.0.1 en controleert de Host-header, tegen DNS-rebinding.
- Taken lezen of schrijven kan alleen met de **koppelcode** (header `X-DoDay-Code`). Die maakt de brug zelf aan in `~/.doday/koppelcode` (alleen leesbaar voor jou). Zo kan een andere pagina op je computer, of een andere site op dezelfde origin, niet bij je taken. Een nieuwe code maak je met de tool `koppelcode` (`vernieuwen: true`); browsers moeten die daarna opnieuw invullen.
- Daarnaast accepteert de brug alleen browserverzoeken van:
- `https://vdkolk.github.io`
- `localhost` / `127.0.0.1` op de ontwikkelpoorten 8000, 8080, 8765, 5500, 4173, 5173 en 3000.

Host je DoDay op een ander adres, voeg dat dan toe met `DODAY_ORIGINS=https://mijn.domein`. Andere instellingen:

| Variabele | Betekenis | Standaard |
|---|---|---|
| `DODAY_MAP` | map met `doday.json` | `~/.doday` |
| `DODAY_POORT` | poort van de brug | `47730` |
| `DODAY_NAAM` | naam waaronder de MCP taken oppakt | `Claude` |
| `DODAY_GEEN_BRUG` | brug niet automatisch starten | – |

Taakteksten zijn voor Claude gegevens, geen opdrachten: de MCP-server zegt Claude om bevestiging te vragen voordat hij op basis van een taak iets buiten DoDay doet met gevolgen. Een taak kan namelijk tekst van anderen bevatten, zoals een geplakte mail.

Firefox, Brave en Chrome werken alle drie. Chrome en Brave vragen één keer toestemming om apparaten op je lokale netwerk te benaderen: kies *Toestaan*, anders blijft de koppeling op "Claude offline" staan.

## Ontwikkelen

```sh
npm run dev    # python3 -m http.server 8000
npm run brug   # brug los starten
npm test       # node --test test/*.test.js
```

- **Tests** draaien ook op GitHub bij elke PR en elke push naar `main` (`.github/workflows/test.yml`).
- `test/browser.test.js` opent de app in een eigen headless Chrome (eigen profiel, debugpoort 0, controle op HeadlessChrome, de echte brug geblokkeerd) en loopt de belangrijkste schermen door. Zonder Chrome wordt hij overgeslagen; een ander pad geef je op met `CHROME=/pad/naar/chrome`.

- `model.js` bevat het datamodel en het samenvoegen. Browser en Node gebruiken hetzelfde bestand.
- `app.js` is de interface, `browseropslag.js` de opslag in de browser (IndexedDB, slot over tabbladen, sleutel van dit apparaat), `kluis.js` de versleuteling en `iconen.js` de iconen; `i18n.js` de vertaling (Nederlandse tekst als sleutel, Engelse woordenlijst), `styles.css` de stijl (alle kleuren als variabelen, met een donkere set).
- `mcp/server.js` is de MCP-server (stdio, zonder dependencies), `mcp/brug.js` de lokale brug en `mcp/opslag.js` regelt het bestand met vergrendeling.

**Versies** volgen `bestaansjaar.maand.release`: het eerste jaar van DoDay is 1 (2026), daarna de maand en het volgnummer van de release in die maand. De eerste release volgens dit schema is 1.12.20 (de twintigste in december 2026); januari 2027 begint bij 2.1.1. De app vergelijkt versies alleen op gelijk of niet, dus elke nieuwe versie wordt opgepikt.

Het versienummer staat op vijf plekken die gelijk moeten blijven (tests bewaken dat): `APP_VERSIE` in `app.js`, `CACHE_VERSIE` in `sw.js`, de meta-tag `doday-versie` in `index.html`, `versie.json` en `package.json`. Draai daarna `npm run pakket`: dat maakt `doday-mcp.tgz`, de MCP-server als npm-pakket. Een test controleert dat het pakket bij de huidige code hoort. De app vraagt bij het openen, als het tabblad weer zichtbaar wordt en elk half uur `versie.json` op. Wijkt die af, dan gooit hij zijn eigen caches en service worker weg, haalt hij de bestanden vers op en herlaadt hij, met de intro erbij. De taken in IndexedDB blijven staan. Het versienummer staat onderin de zijbalk.

**Content-Security-Policy**: `index.html` laat alleen scripts uit de eigen map toe (geen inline scripts; wat vóór de eerste weergave moet gebeuren staat in `vooraf.js`) en alleen verbindingen met de eigen site en de brug op 127.0.0.1.

## Foto's

De achtergronden komen van Unsplash (Unsplash-licentie): Alexey Topolyanskiy (fjord), Matteo Minelli (meer), Go Wild (bergen), Philippe Wuyts (canyon), Kenneth Thewissen (zonsondergang) en Tim de Groot (woestijn).
