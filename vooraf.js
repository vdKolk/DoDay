/* Draait vóór de eerste weergave (gewoon script in <head>, geen module): taal, intro, licht/donker en
   achtergrondfoto direct goed zetten. Staat in een eigen bestand zodat de Content-Security-Policy geen
   inline scripts hoeft toe te staan. */
// Licht/donker direct toepassen, vóór de eerste weergave (zie pasKleurModusToe in app.js).
try {
  // Taal (zie i18n.js): "auto" = Nederlands als de browser Nederlands is, anders Engels.
  var taal = (localStorage.getItem("doday-taal") || "auto").replace(/"/g, "");
  if (taal !== "nl" && taal !== "en") taal = String(navigator.language || "").toLowerCase().indexOf("nl") === 0 ? "nl" : "en";
  document.documentElement.lang = taal;
  // De intro (zonsopgang) één keer per versie: app.js zet doday-intro daarna op het versienummer.
  var versie = document.querySelector('meta[name="doday-versie"]').content;
  if ((localStorage.getItem("doday-intro") || "").replace(/"/g, "") === versie) document.documentElement.classList.add("geen-intro");
  var w = localStorage.getItem("doday-kleurmodus");
  if (w === "licht") document.documentElement.setAttribute("data-theme", "light");
  if (w === "donker") document.documentElement.setAttribute("data-theme", "dark");
  // Achtergrondfoto (zie ACHTERGRONDEN in app.js; een eigen foto zet app.js zelf).
  var a = JSON.parse(localStorage.getItem("doday-achtergrond") || '"fjord"');
  if (["fjord", "meer", "bergen", "canyon", "zonsondergang", "woestijn"].indexOf(a) >= 0) {
    document.documentElement.classList.add("met-foto");
    document.documentElement.style.setProperty("--foto", 'url("achtergronden/' + a + '.jpg")');
  }
} catch (e) {}
