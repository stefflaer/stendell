/* Geheime Konsole hinter dem Bild-Slider
   - 8 schnelle Klicks auf die Pfeile (innerhalb von 1 Sekunde) -> Slider fällt herunter
   - dahinter steckt eine Konsole; "run noclip" führt zur Backrooms-Seite
   - jede andere Eingabe ergibt einen wechselnden Fehlercode */
(() => {
  // ====== EINSTELLUNGEN ======
  const CLICKS_NEEDED  = 5;                  // so viele Klicks ...
  const WINDOW_MS      = 1000;               // ... innerhalb dieser Zeit (Millisekunden)
  const SECRET_COMMAND = "run noclip.exe";       // der richtige Befehl
  const TARGET_PAGE    = "backrooms.html";   // Zielseite
  const TEST_HASH      = "#testkonsole";     // zum Testen: Seite mit dieser Endung aufrufen ("" = aus)
  const PROMPT         = "stendell@void:~$";
  // ===========================

  const slider = document.getElementById("slider");
  const prev   = document.getElementById("prev");
  const next   = document.getElementById("next");
  if (!slider || !prev || !next) return;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- Hilfsfunktionen ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rnd   = n => Math.floor(Math.random() * n);
  const hex   = len => Array.from({ length: len }, () => "0123456789ABCDEF"[rnd(16)]).join("");

  function zalgo(text) {
    return [...text].map(ch => ch === " " ? ch :
      ch + Array.from({ length: 1 + rnd(3) }, () => String.fromCharCode(0x300 + rnd(0x70))).join("")
    ).join("");
  }
  function glitchLine() {
    const chars = "▓▒░█▌▐╬╪¥§Ø@#%&?!";
    return Array.from({ length: 26 + rnd(24) }, () => chars[rnd(chars.length)]).join("");
  }
  function hexLine() {
    return "0x" + hex(6) + ":  " + Array.from({ length: 8 }, () => hex(2)).join(" ") + "  " + glitchLine().slice(0, 6);
  }

  // ---------- Bühne bauen: Konsole liegt hinter dem Slider ----------
  const stage = document.createElement("div");
  stage.className = "stage";
  slider.parentNode.insertBefore(stage, slider);
  stage.appendChild(slider);

  const consoleEl = document.createElement("div");
  consoleEl.className = "console";
  consoleEl.setAttribute("role", "region");
  consoleEl.setAttribute("aria-label", "Terminal");
  consoleEl.innerHTML =
    '<div class="console-out" id="console-out"></div>' +
    '<form class="console-in" id="console-form" autocomplete="off">' +
      '<span class="prompt"></span>' +
      '<input id="console-input" type="text" spellcheck="false" autocapitalize="off" ' +
             'autocomplete="off" autocorrect="off" aria-label="Befehl eingeben">' +
    '</form>';
  stage.insertBefore(consoleEl, slider);

  const out   = consoleEl.querySelector(".console-out");
  const form  = consoleEl.querySelector(".console-in");
  const input = consoleEl.querySelector("input");
  consoleEl.querySelector(".prompt").textContent = PROMPT;

  function print(text, cls) {
    const line = document.createElement("div");
    line.className = "line" + (cls ? " " + cls : "");
    line.textContent = text;
    out.appendChild(line);
    out.scrollTop = out.scrollHeight;
    return line;
  }

  // ---------- Schnelle Klicks erkennen ----------
  let triggered = false;
  const stamps = [];

  function onArrowClick() {
    if (triggered) return;
    const now = performance.now();
    stamps.push(now);
    while (stamps.length && now - stamps[0] > WINDOW_MS) stamps.shift();
    if (stamps.length >= CLICKS_NEEDED) triggerFall();
  }
  prev.addEventListener("click", onArrowClick);
  next.addEventListener("click", onArrowClick);

  // ---------- Slider fällt herunter ----------
  function triggerFall() {
    if (triggered) return;
    triggered = true;

    // Slider aus dem Layout lösen, damit er frei über die Seite fallen kann
    const r = slider.getBoundingClientRect();
    Object.assign(slider.style, {
      position: "fixed", inset: "auto", margin: "0",
      left: r.left + "px", top: r.top + "px",
      width: r.width + "px", height: r.height + "px",
      zIndex: "60", pointerEvents: "none"
    });
    stage.classList.add("open");

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      slider.style.display = "none";
      stage.classList.add("revealed");
      stage.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      setTimeout(boot, 350);
    };

    if (reduceMotion) { finish(); return; }

    slider.classList.add("falling");
    slider.addEventListener("animationend", e => {
      if (e.animationName === "slider-fall") finish();
    });
    setTimeout(finish, 3200);   // Sicherheitsnetz
  }

  // ---------- Konsole: Startsequenz ----------
  const BOOT = [
    { t: "STENDELL-OS v0.0.7 (void-kernel 6.6.6)", c: "dim" },
    { t: "[    0.000000] boot: RAM 640K ............ ok" },
    { t: "[    0.013370] dorf.sys: 171 Einwohner geladen ............ ok" },
    { t: "[    0.042000] kuehe.service: Laser-Kalibrierung ............ FEHLGESCHLAGEN", c: "err" },
    { t: "[    0.066600] fische.d: Beine erkannt (unerwartet)", c: "warn" },
    { glitch: true },
    { t: "[    0.133700] wand.dll: Kollisionsnetz unvollständig", c: "warn" },
    { t: "[    0.404040] raum.404: nicht gefunden", c: "err" },
    { hex: true }, { hex: true },
    { t: "[    0.666000] level.-1: Zugang ............ unbekannt" },
    { t: "[    1.000000] noclip.exe: bereit (Start mit: run <programm>)", c: "ok" },
    { zalgo: "Du solltest nicht hier sein.", c: "warn" },
    { glitch: true },
    { t: "Warte auf Eingabe ...", c: "dim" }
  ];

  async function boot() {
    for (const step of BOOT) {
      if (step.t)     print(step.t, step.c);
      if (step.glitch) print(glitchLine(), "dim");
      if (step.hex)    print(hexLine(), "dim");
      if (step.zalgo)  print(zalgo(step.zalgo), step.c);
      await sleep(70 + rnd(130));
    }
    form.classList.add("ready");
    input.focus({ preventScroll: true });
    scheduleAmbient();
  }

  // ---------- Gruselige Zwischenmeldungen ----------
  const AMBIENT = [
    "etwas bewegt sich in Sektor 7",
    "das Summen der Lampen wird lauter",
    "Schritte? ... nein.",
    "feuchter Teppich erkannt",
    "noclip.exe wartet.",
    "jemand hat deine Eingabe gelesen"
  ];
  let ambientTimer = null;
  function scheduleAmbient() {
    clearTimeout(ambientTimer);
    ambientTimer = setTimeout(() => {
      const t = (1000 + performance.now() / 1000).toFixed(6).padStart(12, " ");
      print("[" + t + "] " + AMBIENT[rnd(AMBIENT.length)], "dim");
      scheduleAmbient();
    }, 14000 + rnd(14000));
  }

  // ---------- Eingabe ----------
  const ERRORS = [
    "Befehl nicht gefunden. Die Wände hören mit.",
    "Zugriff verweigert: Kuh-Laser blockiert den Port.",
    "SEGMENTATION FAULT (Level -1 wackelt)",
    "Kein Signal. Der Fisch hat die Beine genommen.",
    "Unbekannter Befehl. Versuch etwas Mutigeres.",
    "Syntaxfehler in realitaet.dll, Zeile 404",
    "Wand nicht gefunden. Boden auch nicht.",
    "Berechtigung fehlt: du bist nur Gast in Stendell.",
    "Timeout: Ortsschild antwortet nicht.",
    "Buffer Overflow: zu viel Gelb.",
    "Warnung: etwas hat deine Eingabe gelesen.",
    "Fehler beim Fehler. Bitte Fehler erneut fehlern.",
    "Kernel Panic: Dorfkirche läutet unaufgefordert.",
    "Ungültiger Opcode. Der Teppich ist feucht."
  ];
  let lastError = -1;
  let locked = false;
  const cmdHistory = [];
  let histIdx = 0;

  function showError() {
    let i;
    do { i = rnd(ERRORS.length); } while (i === lastError);
    lastError = i;
    print("FEHLER 0x" + hex(4) + ": " + ERRORS[i], "err");
    consoleEl.classList.remove("hit");
    void consoleEl.offsetWidth;
    consoleEl.classList.add("hit");
  }

  form.addEventListener("submit", e => {
    e.preventDefault();
    if (locked) return;
    const raw = input.value;
    input.value = "";
    if (!raw.trim()) return;
    cmdHistory.push(raw);
    histIdx = cmdHistory.length;
    print(PROMPT + " " + raw, "cmd");

    const norm = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (norm === SECRET_COMMAND) noclip();
    else showError();
  });

  input.addEventListener("keydown", e => {
    if (e.key === "ArrowUp" && cmdHistory.length) {
      e.preventDefault();
      histIdx = Math.max(0, histIdx - 1);
      input.value = cmdHistory[histIdx];
    } else if (e.key === "ArrowDown" && cmdHistory.length) {
      e.preventDefault();
      histIdx = Math.min(cmdHistory.length, histIdx + 1);
      input.value = cmdHistory[histIdx] || "";
    }
  });

  consoleEl.addEventListener("click", () => {
    if (form.classList.contains("ready") && !locked && !String(window.getSelection())) {
      input.focus({ preventScroll: true });
    }
  });

  // ---------- Erfolg: noclip ----------
  async function noclip() {
    locked = true;
    input.disabled = true;
    clearTimeout(ambientTimer);

    print("noclip.exe wird gestartet ...", "ok");
    await sleep(500);
    const bar = print("", "ok");
    for (let i = 0; i <= 20; i++) {
      bar.textContent = "[" + "█".repeat(i) + "░".repeat(20 - i) + "] " + (i * 5) + "%";
      await sleep(60);
    }
    print("Kollisionserkennung ........ AUS", "ok");
    await sleep(350);
    print("Wände ...................... durchlässig", "ok");
    await sleep(350);
    print(zalgo("Willkommen auf Level 0."), "warn");
    await sleep(600);

    consoleEl.classList.add("noclip");
    const overlay = document.createElement("div");
    overlay.className = "noclip-overlay";
    document.body.appendChild(overlay);
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add("on")));
    await sleep(1600);
    window.location.href = TARGET_PAGE;
  }

  // Zurück-Button: Seite nicht im Zwischenzustand anzeigen
  window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });


  // ---------- Rückkehr aus den Backrooms: Zeit anzeigen ----------
  function fmt(ms) { const t = ms / 1000, m = Math.floor(t / 60); return String(m).padStart(2, "0") + ":" + (t - m * 60).toFixed(1).padStart(4, "0"); }
  async function returnFromBackrooms() {
    const q = new URLSearchParams(location.search);
    let ms = parseInt(q.get("zeit"), 10), deaths = parseInt(q.get("tode"), 10) || 0, notes = null, best = null;
    try {
      const r = JSON.parse(sessionStorage.getItem("stendell_backrooms_finish") || "null");
      if (r) { ms = r.ms; deaths = r.deaths; notes = r.notes; best = r.best; }
      if (!best) best = parseFloat(localStorage.getItem("stendell_backrooms_best") || "0") || null;
    } catch (e) { }
    if (!(ms > 0)) return false;
    triggered = true; locked = true;
    slider.style.display = "none";
    stage.classList.add("open", "revealed");
    stage.scrollIntoView({ block: "nearest" });
    const L = [
      ["STENDELL-OS: Verbindung wiederhergestellt.", "ok"], [glitchLine(), "dim"],
      [zalgo("Du bist zurück."), "warn"], [hexLine(), "dim"],
      ["noclip.exe beendet (Exit-Code 0)", "ok"], ["", "dim"],
      ["== SITZUNGSBERICHT ==", "ok"],
      ["Zeit im Backrooms-Raum ... " + fmt(ms), "ok"],
      ["Gefundene Notizen ........ " + (notes === null ? "?" : notes), "dim"],
      ["Erwischt worden .......... " + deaths + "x", deaths ? "warn" : "ok"]
    ];
    if (best) L.push(["Bestzeit .................. " + fmt(best) + (best === ms ? "  (NEUER REKORD)" : ""), "ok"]);
    L.push(["", "dim"], ["Erneut versuchen mit: run noclip", "dim"]);
    for (const [t, c] of L) { print(t, c); await sleep(120 + rnd(160)); }
    try { sessionStorage.removeItem("stendell_backrooms_finish"); } catch (e) { }
    history.replaceState(null, "", location.pathname);
    locked = false; form.classList.add("ready"); input.focus({ preventScroll: true }); scheduleAmbient();
    return true;
  }
  if (location.hash === "#konsole") { returnFromBackrooms(); return; }

  // Testmodus: Seite mit #testkonsole aufrufen
  if (TEST_HASH && location.hash === TEST_HASH) setTimeout(triggerFall, 600);
})();
