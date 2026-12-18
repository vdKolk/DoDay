/* Vertalingen voor DoDay. De Nederlandse tekst is zelf de sleutel: t("Taak toevoegen") geeft in het Engels
   "Add task". Ontbreekt een vertaling, dan blijft de Nederlandse tekst staan (nooit een lege tekst).
   Variabelen gaan via {naam}: t("Verplaatst naar {naam}", { naam }). Meervoud: tn(n, "1 taak", "{n} taken").
   De taalkeuze staat in localStorage onder doday-taal: "auto" | "nl" | "en" (index.html leest hem ook). */

const SLEUTEL = "doday-taal";

export function taalKeuze() {
  try { const k = (localStorage.getItem(SLEUTEL) || "").replace(/"/g, ""); return k === "nl" || k === "en" ? k : "auto"; }
  catch { return "auto"; }
}
// "auto": Nederlands als de browser Nederlands is, anders Engels.
const bepaal = (keuze) => (keuze === "nl" || keuze === "en" ? keuze
  : String(globalThis.navigator?.language || "").toLowerCase().startsWith("nl") ? "nl" : "en");

export let taal = bepaal(taalKeuze());

export function zetTaal(keuze) {
  try { localStorage.setItem(SLEUTEL, keuze); } catch {}
  taal = bepaal(keuze);
  document.documentElement.lang = taal;
}

export function t(nl, vars) {
  const tekst = (taal === "en" && EN[nl]) || nl;
  return vars ? tekst.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : tekst;
}
export const tn = (n, enkelvoud, meervoud, vars) => t(n === 1 ? enkelvoud : meervoud, { n, ...vars });

export const locale = () => (taal === "en" ? "en-US" : "nl-NL");

const NAMEN = {
  nl: {
    maanden: ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"],
    maandenVol: ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"],
    dagen: ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"],
    weekKort: ["ma", "di", "wo", "do", "vr", "za", "zo"], // kalender begint op maandag
  },
  en: {
    maanden: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    maandenVol: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    dagen: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
    weekKort: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  },
};
export const namen = () => NAMEN[taal];

const EN = {
  // Datums en tijden
  "{dag} {maand}": "{maand} {dag}",
  "{dag} {maand} {jaar}": "{maand} {dag}, {jaar}",
  "{weekdag} {dag} {maand}": "{weekdag}, {maand} {dag}",
  "{dd}-{mm}-{jaar} {tijd}": "{datum}, {tijd}",
  "Vandaag": "Today",
  "Morgen": "Tomorrow",
  "Gisteren": "Yesterday",
  "zojuist": "just now",
  "{n} min geleden": "{n} min ago",
  "vandaag om {uur}": "today at {uur}",
  "gisteren om {uur}": "yesterday at {uur}",
  "{datum} om {uur}": "{datum} at {uur}",

  // Vaste namen
  "Laag": "Low",
  "Normaal": "Medium",
  "Hoog": "High",
  "Te doen": "To do",
  "Bezig": "In progress",
  "Afgerond": "Done",
  "Handmatig": "Manual",
  "Deadline": "Due date",
  "Prioriteit": "Priority",
  "Naam": "Name",
  "Openstaande taken": "Incomplete tasks",
  "Alle taken": "All tasks",
  "Afgeronde taken": "Completed tasks",
  "Taaknaam": "Task name",
  "Toegewezen": "Assignee",
  "Status": "Status",
  "Categorie": "Category",
  "Ik": "Me",
  "Meer": "Lake",
  "Bergen": "Mountains",
  "Zonsondergang": "Sunset",
  "Woestijn bij nacht": "Desert at night",

  // Verwijzing voor Claude
  "Categorie: {naam}": "Category: {naam}",
  "Deadline: {datum}": "Due date: {datum}",
  "Prioriteit: {prio}": "Priority: {prio}",
  "Status: {status}": "Status: {status}",
  "Toegewezen aan: {wie}": "Assignee: {wie}",
  'DoDay-taak "{titel}" (id: {id})': 'DoDay task "{titel}" (id: {id})',
  "Subtaken:": "Subtasks:",
  'Gebruik de DoDay-MCP om deze taak op te halen of op te pakken (taak: "{id}").': 'Use the DoDay MCP to fetch or pick up this task (task: "{id}").',
  "Openen in DoDay: {link}": "Open in DoDay: {link}",
  "Verwijzing voor Claude kopiëren (c)": "Copy reference for Claude (c)",
  "Verwijzing voor Claude kopiëren": "Copy reference for Claude",

  // Opslag en back-ups
  "Opslaan mislukt: {fout}": "Saving failed: {fout}",
  "Back-up gedownload. Bewaar het bestand op een veilige plek.": "Backup downloaded. Keep the file in a safe place.",
  "Dit bestand is geen DoDay-back-up ({fout}).": "This file is not a DoDay backup ({fout}).",
  "Back-up terugzetten?": "Restore backup?",
  "In <b>{bestand}</b> staan {taken} en {cats}.": "<b>{bestand}</b> contains {taken} and {cats}.",
  "{n} taak": "{n} task",
  "{n} taken": "{n} tasks",
  "{n} categorie": "{n} category",
  "{n} categorieën": "{n} categories",
  "Je huidige takenlijst wordt hierdoor <b>vervangen</b>: taken die niet in de back-up staan, verdwijnen. Maak eventueel eerst een back-up van de huidige stand.":
    "This <b>replaces</b> your current task list: tasks that are not in the backup will disappear. You may want to back up the current state first.",
  "Annuleren": "Cancel",
  "Terugzetten": "Restore",
  "Back-up teruggezet.": "Backup restored.",
  "Kon de opgeslagen taken niet lezen: {fout}": "Could not read the saved tasks: {fout}",

  // Groepen
  "Resultaten voor “{zoek}”": "Results for “{zoek}”",
  "Zonder sectie": "No section",
  "Taken": "Tasks",
  "Te laat": "Overdue",
  "Komende 7 dagen": "Next 7 days",
  "Later": "Later",
  "Zonder deadline": "No due date",
  "Zonder categorie": "No category",

  // Topbalk
  "Zijbalk tonen of verbergen": "Show or hide sidebar",
  "Start": "Home",
  "Nieuw": "New",
  "Zoeken": "Search",
  "Zoeken in taken": "Search tasks",
  "Claude gekoppeld": "Claude connected",
  "Claude offline": "Claude offline",
  "Koppeling uit": "Connection off",
  "Koppelen…": "Connecting…",
  "Gesynchroniseerd met {map}": "Synced with {map}",
  "de brug": "the bridge",
  "Uitleg over de koppeling met Claude": "About the connection with Claude",
  "Alles staat in de back-up van {tijd}": "Everything is in the backup from {tijd}",
  "Er zijn wijzigingen die nog niet in een back-up staan. Klik om er een te downloaden.": "Some changes are not in a backup yet. Click to download one.",
  "Back-up": "Backup",
  "actueel": "up to date",
  "maken": "now",
  "Instellingen": "Settings",
  "Weergaven en categorieën": "Views and categories",
  "Taakdetails": "Task details",

  // Zijbalk
  "Mijn taken": "My tasks",
  "Sleep een taak hierheen om hem aan Claude toe te wijzen": "Drag a task here to assign it to Claude",
  "Categorieën": "Categories",
  "Nieuwe categorie": "New category",
  "Nieuwe naam": "New name",
  "Opties voor {naam}": "Options for {naam}",
  "Categorie toevoegen": "Add category",
  "Personen": "People",
  "Nieuwe persoon": "New person",
  "Sleep een taak hierheen om hem bij {naam} te leggen": "Drag a task here to assign it to {naam}",
  "Persoon toevoegen": "Add person",
  "Je taken staan alleen in deze browser.": "Your tasks are stored only in this browser.",
  "Back-up downloaden": "Download backup",
  "Versie van DoDay": "DoDay version",
  "Er is een nieuwe versie van DoDay ({versie}).": "A new version of DoDay is available ({versie}).",
  "Nu laden": "Load now",
  "intro opnieuw afspelen": "replay the intro",
  "Koppelcode nodig": "Pairing code needed",
  "<span class=\"let-op-tekst\">Koppelcode nodig.</span> De brug draait, maar wil eerst de koppelcode zien. Vraag Claude: <i>“geef mijn DoDay-koppelcode”</i> en open de link, of plak de code hieronder.": "<span class=\"let-op-tekst\">Pairing code needed.</span> The bridge is running but wants the pairing code first. Ask Claude: <i>“give me my DoDay pairing code”</i> and open the link, or paste the code below.",
  "Koppelcode": "Pairing code",
  "Met Node 20 of nieuwer, zonder de code te downloaden. In Claude Code:": "With Node 20 or newer, without downloading the code. In Claude Code:",
  "Claude Desktop: zet in <i>Instellingen › Developer › Edit Config</i> onder <code>mcpServers</code>:": "Claude Desktop: under <i>Settings › Developer › Edit Config</i>, add to <code>mcpServers</code>:",
  "Wacht op input": "Waiting for input",
  "Reactie verwijderen": "Delete comment",
  "Reactie verwijderd.": "Comment deleted.",
  "Klik om over te slaan": "Click to skip",
  "uit ~/.doday/koppelcode": "from ~/.doday/koppelcode",
  "De koppelcode zorgt dat alleen deze DoDay je taken via de brug kan lezen, en geen andere pagina op je computer. Je vindt hem in <code>~/.doday/koppelcode</code>, of vraag Claude erom.": "The pairing code makes sure only this DoDay can read your tasks through the bridge, not any other page on your computer. You'll find it in <code>~/.doday/koppelcode</code>, or ask Claude for it.",
  "Dat lijkt geen geldige koppelcode.": "That doesn't look like a valid pairing code.",
  "Koppelcode opgeslagen. DoDay synchroniseert nu met Claude.": "Pairing code saved. DoDay now syncs with Claude.",

  // Kop en werkbalk
  "Naam van de categorie": "Category name",
  "Klik om de naam te wijzigen": "Click to rename",
  "Opties voor deze categorie": "Options for this category",
  "Naam van de persoon": "Person's name",
  "Opties voor deze persoon": "Options for this person",
  "Toegewezen aan Claude": "Assigned to Claude",
  "Lijst": "List",
  "Bord": "Board",
  "Kalender": "Calendar",
  "Taak toevoegen": "Add task",
  "Meer toevoegen": "Add more",
  "Sorteren": "Sort",
  "Sorteren: {wijze}": "Sort: {wijze}",
  "Groeperen: {wijze}": "Group: {wijze}",

  // Lijst, bord en kalender
  "Naam van de sectie": "Section name",
  "Uitklappen": "Expand",
  "Inklappen": "Collapse",
  "Opties voor sectie": "Section options",
  "Geen taken.": "No tasks.",
  "Weer openzetten": "Mark incomplete",
  "Afvinken": "Mark complete",
  "Markeer als voltooid": "Mark complete",
  "Subtaken": "Subtasks",
  "Reacties": "Comments",
  "Heeft een beschrijving": "Has a description",
  "Details": "Details",
  "Naam van de taak, Enter om toe te voegen": "Task name, Enter to add",
  "Naam van de nieuwe taak": "Name of the new task",
  "Taak toevoegen…": "Add task…",
  "Naam van de sectie, Enter om toe te voegen": "Section name, Enter to add",
  "Naam van de nieuwe sectie": "Name of the new section",
  "Sectie toevoegen": "Add section",
  "Begin met je eerste taak": "Start with your first task",
  "Klik op <b>Taak toevoegen</b> of druk op <kbd>n</kbd>. Maak in de zijbalk categorieën aan om je werk te ordenen, en verdeel ze in secties.":
    "Click <b>Add task</b> or press <kbd>n</kbd>. Create categories in the sidebar to organize your work, and split them into sections.",
  "Vorige maand": "Previous month",
  "Volgende maand": "Next month",
  "Taak toevoegen op {datum}": "Add task on {datum}",

  // Startpagina
  "Goedenacht": "Good evening",
  "Goedemorgen": "Good morning",
  "Goedemiddag": "Good afternoon",
  "Goedenavond": "Good evening",
  "<b>{n}</b> taak afgerond deze week": "<b>{n}</b> task completed this week",
  "<b>{n}</b> taken afgerond deze week": "<b>{n}</b> tasks completed this week",
  "<b>{n}</b> openstaand": "<b>{n}</b> open",
  "<b>{n}</b> bezig": "<b>{n}</b> in progress",
  "<b>{n}</b> te laat": "<b>{n}</b> overdue",
  "Binnenkort": "Upcoming",
  "Niets te laat. Mooi zo!": "Nothing overdue. Nice!",
  "Nog niets afgerond.": "Nothing completed yet.",
  "Geen openstaande taken.": "No open tasks.",
  "Alle taken bekijken": "View all tasks",
  "Categorie maken": "Create category",
  "{n} open taak": "{n} open task",
  "{n} open taken": "{n} open tasks",
  "gekoppeld": "connected",
  "niet gekoppeld": "not connected",
  "Wijs een taak toe aan Claude (kolom <i>Toegewezen</i>) en vraag in Claude Code: <i>“pak mijn DoDay-taken op”</i>.":
    "Assign a task to Claude (<i>Assignee</i> column) and ask in Claude Code: <i>“pick up my DoDay tasks”</i>.",

  // Detailpaneel
  "Titel": "Title",
  "Beschrijving": "Description",
  "Waar gaat deze taak over?": "What is this task about?",
  "Stel een vraag of plaats een update…": "Ask a question or post an update…",
  "Reactie": "Comment",
  "Reageren": "Comment",
  "Voltooid": "Completed",
  "Kopieert titel, details en id; plak in Claude of sleep de taak naar Claude (c)": "Copies title, details and id; paste into Claude or drag the task to Claude (c)",
  "Kopieer voor Claude": "Copy for Claude",
  "Taak verwijderen": "Delete task",
  "Sluiten (Esc)": "Close (Esc)",
  "Paneel sluiten": "Close panel",
  "Deze taak is voltooid op {tijd}.": "This task was completed on {tijd}.",
  "Deze taak is voltooid.": "This task is completed.",
  "Claude is met deze taak bezig.": "Claude is working on this task.",
  "Toegewezen aan": "Assignee",
  "Niemand": "No assignee",
  "Geen deadline": "No due date",
  "Geen sectie": "No section",
  "Geen": "None",
  "{klaar} van {n}": "{klaar} of {n}",
  "Subtaak": "Subtask",
  "Subtaak verwijderen": "Delete subtask",
  "Subtaak toevoegen": "Add subtask",
  "Nieuwe subtaak": "New subtask",
  "Taak aangemaakt": "Task created",
  "Activiteit": "Activity",

  // Uitklappers
  "pakt hem op via de koppeling": "picks it up via the connection",
  "Nieuwe persoon, Enter": "New person, Enter",
  "Nieuwe categorie…": "New category…",
  "Nieuwe sectie, Enter": "New section, Enter",
  "Nieuwe sectie": "New section",
  "Naam wijzigen": "Rename",
  "Kleur": "Color",
  "Kleur {kleur}": "Color {kleur}",
  "Categorie verwijderen…": "Delete category…",
  "Persoon verwijderen…": "Delete person…",
  "Naar links": "Move left",
  "Omhoog": "Move up",
  "Naar rechts": "Move right",
  "Omlaag": "Move down",
  "Sectie verwijderen…": "Delete section…",
  "Taak": "Task",
  "Persoon": "Person",
  "Sectie in deze categorie": "Section in this category",
  "Jouw naam": "Your name",
  "Bijv. Ruben": "E.g. Ruben",
  "Gegevens": "Data",
  "laatste: {tijd}": "last: {tijd}",
  "nog nooit gemaakt": "never made",
  "Back-up terugzetten…": "Restore backup…",
  "Koppeling met Claude…": "Connection with Claude…",
  "Weergave": "Appearance",
  "Automatisch": "Automatic",
  "Licht": "Light",
  "Donker": "Dark",
  "Taal": "Language",
  "Uitleg en sneltoetsen": "Help and keyboard shortcuts",
  "Typ: morgen, vr, 14-1, +3": "Type: tomorrow, fri, 14-1, +3",
  "Deadline typen": "Type a due date",
  "Over een week": "In a week",
  "Deadline wissen": "Clear due date",

  // Meldingen en dialogen
  "“{titel}” voltooid": "“{titel}” completed",
  "Ongedaan maken": "Undo",
  "“{naam}” verwijderd": "“{naam}” deleted",
  "Kopiëren is niet gelukt.": "Copying failed.",
  "Verwijzing naar “{titel}” gekopieerd. Plak hem in Claude.": "Reference to “{titel}” copied. Paste it into Claude.",
  "Deze taak staat (nog) niet in deze browser.": "This task is not in this browser (yet).",
  "Bijv. Werk, Thuis, Verbouwing": "E.g. Work, Home, Renovation",
  "Categorie “{naam}” verwijderen?": "Delete category “{naam}”?",
  "Er staat 1 taak in deze categorie. Wat moet daarmee gebeuren?": "There is 1 task in this category. What should happen to it?",
  "Er staan {n} taken in deze categorie. Wat moet daarmee gebeuren?": "There are {n} tasks in this category. What should happen to them?",
  "Deze categorie is leeg.": "This category is empty.",
  "Taken ook verwijderen": "Delete tasks too",
  "Taken bewaren": "Keep tasks",
  "Verwijderen": "Delete",
  "Categorie “{naam}” verwijderd": "Category “{naam}” deleted",
  "Bijv. Louise": "E.g. Louise",
  "Taken die bij deze persoon liggen, zie je onder <i>Personen</i> in de zijbalk.": "Tasks assigned to this person appear under <i>People</i> in the sidebar.",
  "“{naam}” verwijderen?": "Delete “{naam}”?",
  "Er ligt 1 taak bij {naam}. Die blijft bestaan, maar ligt daarna bij niemand.": "1 task is assigned to {naam}. It will be kept, but no longer assigned to anyone.",
  "Er liggen {n} taken bij {naam}. Die blijven bestaan, maar liggen daarna bij niemand.": "{n} tasks are assigned to {naam}. They will be kept, but no longer assigned to anyone.",
  "Er liggen geen taken bij deze persoon.": "No tasks are assigned to this person.",
  "Sectie “{naam}” verwijderen?": "Delete section “{naam}”?",
  "Er staat 1 taak in deze sectie.": "There is 1 task in this section.",
  "Er staan {n} taken in deze sectie.": "There are {n} tasks in this section.",
  "Deze sectie is leeg.": "This section is empty.",
  "Er bestaat al een persoon “{naam}”.": "A person named “{naam}” already exists.",
  "De titel is intussen elders gewijzigd; jouw versie is niet opgeslagen.": "The title was changed elsewhere in the meantime; your version was not saved.",
  "De beschrijving is intussen elders gewijzigd; jouw versie is niet opgeslagen.": "The description was changed elsewhere in the meantime; your version was not saved.",
  "Toch mijn versie": "Keep my version",
  "“{titel}” toegewezen aan Claude": "“{titel}” assigned to Claude",
  "Verwijzing kopiëren": "Copy reference",
  "“{titel}” ligt nu bij {naam}": "“{titel}” is now with {naam}",
  "Verplaatst naar {naam}": "Moved to {naam}",
  "Sluiten": "Close",

  // Koppeling met Claude
  "<span class=\"ok-tekst\">Verbonden.</span> Taken worden gesynchroniseerd met <code>{map}</code>.":
    "<span class=\"ok-tekst\">Connected.</span> Tasks are synced with <code>{map}</code>.",
  "<span class=\"let-op-tekst\">Niet bereikbaar.</span> De brug draait niet. Hij start vanzelf zodra je Claude Code opent met de DoDay-MCP, of los met <code>npm run brug</code> in de projectmap.":
    "<span class=\"let-op-tekst\">Not reachable.</span> The bridge is not running. It starts automatically when you open Claude Code with the DoDay MCP, or on its own with <code>npm run brug</code> in the project folder.",
  "De koppeling staat uit. DoDay werkt dan alleen in deze browser.": "The connection is off. DoDay then works only in this browser.",
  "Bezig met verbinden…": "Connecting…",
  "Koppeling met Claude": "Connection with Claude",
  "Je taken staan in deze browser. Via de koppeling kan Claude (Claude Code) taken toevoegen, opzoeken, oppakken, afvinken en reacties plaatsen. Zolang DoDay open staat zie je dat binnen een paar seconden terug. Wat Claude doet terwijl DoDay dicht is, komt binnen zodra je de pagina weer opent.":
    "Your tasks are stored in this browser. Through the connection, Claude (Claude Code) can add, find, pick up and complete tasks, and post comments. While DoDay is open, you see this within a few seconds. What Claude does while DoDay is closed comes in as soon as you open the page again.",
  "Eenmalig instellen": "One-time setup",
  "/pad/naar": "/path/to",
  "Vraag daarna bijvoorbeeld: <i>“zet ‘offerte nakijken’ op mijn DoDay-lijst onder Werk, deadline vrijdag”</i>, <i>“pak de volgende taak uit DoDay op”</i> of <i>“werk mijn Claude-taken in DoDay af”</i>.":
    "Then ask, for example: <i>“put ‘review quote’ on my DoDay list under Work, due Friday”</i>, <i>“pick up the next task from DoDay”</i> or <i>“finish my Claude tasks in DoDay”</i>.",
  "Koppeling": "Connection",
  "aan": "on",
  "Poort": "Port",

  // Uitleg
  "Uitleg": "Help",
  "Werken met DoDay": "Working with DoDay",
  "<b>Categorieën</b> werken als projecten: elk met een lijst, een bord en een kalender. Verdeel ze met <i>Sectie toevoegen</i>.":
    "<b>Categories</b> work like projects: each has a list, a board and a calendar. Split them up with <i>Add section</i>.",
  "<b>Taak toevoegen:</b> via <i>Taak toevoegen</i>, de + bij een sectie, of <kbd>n</kbd>. Na Enter kun je meteen de volgende typen.":
    "<b>Add a task:</b> with <i>Add task</i>, the + next to a section, or <kbd>n</kbd>. After Enter you can type the next one right away.",
  "<b>Direct aanpassen:</b> klik in de lijst op een cel (toegewezen, deadline, prioriteit, status) om hem te wijzigen.":
    "<b>Edit in place:</b> click a cell in the list (assignee, due date, priority, status) to change it.",
  "<b>Details:</b> klik op een taak voor beschrijving, subtaken en activiteit. Plaats daar reacties; Claude doet dat ook.":
    "<b>Details:</b> click a task for its description, subtasks and activity. Post comments there; Claude does too.",
  "<b>Slepen:</b> naar een andere plek, sectie of kolom, naar een categorie of persoon in de zijbalk, of in de kalender naar een andere dag.":
    "<b>Drag:</b> to another position, section or column, to a category or person in the sidebar, or to another day in the calendar.",
  "<b>Personen:</b> leg een taak bij iemand via de kolom <i>Toegewezen</i>, of sleep hem op een naam onder <i>Personen</i> in de zijbalk.":
    "<b>People:</b> assign a task to someone with the <i>Assignee</i> column, or drag it onto a name under <i>People</i> in the sidebar.",
  "<b>Toewijzen aan Claude:</b> via de kolom <i>Toegewezen</i>, of sleep de taak op <i>Claude</i> in de zijbalk. Claude pakt die taken eerst op als je vraagt om DoDay-taken af te werken.":
    "<b>Assign to Claude:</b> with the <i>Assignee</i> column, or drag the task onto <i>Claude</i> in the sidebar. Claude picks up those tasks first when you ask it to work on DoDay tasks.",
  "<b>Eén taak aan Claude geven:</b> klik op het Claude-sterretje bij een taak (of druk <kbd>c</kbd>) en plak de verwijzing in Claude. Je kunt een taak ook rechtstreeks naar het Claude-venster slepen.":
    "<b>Hand one task to Claude:</b> click the Claude star on a task (or press <kbd>c</kbd>) and paste the reference into Claude. You can also drag a task straight into the Claude window.",
  "Sneltoetsen": "Keyboard shortcuts",
  "nieuwe taak": "new task",
  "verwijzing voor Claude kopiëren": "copy reference for Claude",
  "zoeken": "search",
  "paneel of menu sluiten": "close panel or menu",
  "reactie plaatsen": "post comment",
  "Waar staan mijn gegevens?": "Where is my data stored?",
  "Alleen in deze browser (IndexedDB), op dit apparaat. Er gaat niets naar internet. Maak dus regelmatig een back-up: de knop rechtsboven is <span class=\"let-op-tekst\">oranje</span> zodra er wijzigingen zijn die nog niet in een back-up staan en downloadt met één klik een <code>.json</code>. Terugzetten gaat via je avatar rechtsboven → <i>Back-up terugzetten</i>. Is Claude gekoppeld, dan staat er ook een kopie in <code>~/.doday/doday.json</code>.":
    "Only in this browser (IndexedDB), on this device. Nothing is sent to the internet, so make a backup regularly: the button at the top right turns <span class=\"let-op-tekst\">orange</span> when there are changes that are not in a backup yet, and downloads a <code>.json</code> file with one click. To restore, use your avatar at the top right → <i>Restore backup</i>. If Claude is connected, there is also a copy in <code>~/.doday/doday.json</code>.",

  // Achtergrond
  "Kies een afbeelding (jpg, png, webp…).": "Choose an image (jpg, png, webp…).",
  "Foto opslaan mislukt: {fout}": "Saving the photo failed: {fout}",
  "Achtergrond": "Background",
  "Geen foto": "No photo",
  "Eigen foto kiezen": "Choose your own photo",
  "Eigen": "Custom",
  "Foto: {maker} op Unsplash": "Photo: {maker} on Unsplash",
  "Eigen foto": "Custom photo",
  "andere kiezen": "choose another",
};
