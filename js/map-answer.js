// Adventure Labs Helfer 1.0.2: answer stations directly from the map,
// switch between Karte and Liste, search places worldwide.
// Built on Power Walk Adventure by Friends of the Heron (EUPL 1.2).
import Labs from "./labs.js";
import Map from "./map.js";
import Helper from "./helper.js";
import { distanceMeters } from "./lab-cache.js";

const sheet = () => document.getElementById("alh-sheet");
let currentId = null;
let currentGroup = [];
let loadToken = 0;

const esc = (text) => String(text ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

function labById(id) {
    return (Labs.labs || []).find(l => l.id === id) || Helper.loadDetail(id) || null;
}

function ensureListNode(lab) {
    if (!lab || document.getElementById("id" + lab.id)) return;
    const holder = document.getElementById("labs-holder");
    const template = document.getElementById("lab_template");
    if (!holder || !template) return;
    if (!holder.querySelector("[id^='id']")) holder.innerHTML = "";
    Labs.showLab(lab, template, holder);
}

function isDone(id) {
    const s = Helper.getStage(id);
    return !!(s && s.status === "correct");
}

function renderPicker() {
    const pick = document.getElementById("alh-sheet-pick");
    if (currentGroup.length < 2) {
        pick.classList.add("hidden");
        pick.innerHTML = "";
        return;
    }
    pick.classList.remove("hidden");
    pick.innerHTML = '<div class="alh-pick-title">Hier sind ' + currentGroup.length + ' Stationen. Wähle eine aus:</div>' +
        currentGroup.map(id => {
            const lab = labById(id) || {};
            const done = isDone(id);
            return '<button type="button" class="alh-pick' + (id === currentId ? " active" : "") + (done ? " done" : "") + '" data-pick="' + esc(id) + '">' +
                '<span class="alh-pick-state">' + (done ? "✓" : esc(lab._nr || "")) + '</span>' +
                '<span class="alh-pick-text"><b>' + esc(lab.adventure || "Adventure Lab") + '</b><br>' + esc(lab.title || "Station") +
                (Helper.isNote(Helper.getStage(id)) ? ' <span class="alh-note-badge">✎ Notiz</span>' : "") + '</span>' +
                '</button>';
        }).join("");
}

function renderLoading(lab) {
    const c = document.getElementById("alh-sheet-content");
    const primary = lab && lab.id ? arrivalHtml(lab) + primaryOpenHtml(lab) : "";
    c.innerHTML = headHtml(lab) + primary + '<div class="alh-sheet-loading">Station wird geladen …</div>';
}

function headHtml(lab) {
    lab = lab || {};
    const img = lab.key_image_url ? '<img class="alh-sheet-img" src="' + esc(lab.key_image_url) + '" alt="" />' : "";
    const nr = lab._nr ? "Station " + esc(lab._nr) + (lab.stages ? " von " + esc(lab.stages) : "") : "";
    return '<div class="alh-sheet-head">' + img +
        '<div class="alh-sheet-names">' +
        '<div class="alh-sheet-adventure">' + esc(lab.adventure || "Adventure Lab") + '</div>' +
        '<div id="alh-sheet-title" class="alh-sheet-title">' + esc(lab.title || "Station") + (isDone(lab.id) ? ' <span class="alh-sheet-done">✓ geschafft</span>' : "") + '</div>' +
        (nr ? '<div class="alh-sheet-nr">' + nr + '</div>' : "") +
        '</div></div>';
}

function renderStation(lab) {
    const c = document.getElementById("alh-sheet-content");
    const listNode = document.getElementById("id" + lab.id);
    const distance = listNode ? (listNode.dataset.distance ?? "") : "";
    const color = lab.color || "sky";
    const desc = (lab.description || "").trim().replace(/\n/g, "<br />");
    const saved = Helper.getStage(lab.id);
    const oldWrap = c.querySelector(".alh-sheet-answer-wrap");
    const expanded = !!(oldWrap && oldWrap.dataset.stage === lab.id && !oldWrap.classList.contains("hidden"));
    c.innerHTML = headHtml(lab) +
        arrivalTop(lab) +
        '<div class="lab border-' + esc(color) + ' alh-sheet-lab" data-sheet-lab="' + esc(lab.id) + '">' +
        (desc ? '<div class="description">' + desc + '</div>' : "") +
        '<div class="challenge">' + (lab.question || "") + '</div>' +
        '<button type="button" class="alh-answer-toggle" data-toggle-answer aria-expanded="' + String(expanded) + '">' +
        (expanded ? 'Antwortfeld ausblenden' : 'Antwort hier eintragen') + '</button>' +
        '<div class="alh-sheet-answer-wrap' + (expanded ? '' : ' hidden') + '" data-stage="' + esc(lab.id) + '">' +
        '<div class="answer" data-stage="' + esc(lab.id) + '">' +
        '<div class="alh-question-label">Deine Antwort</div>' +
        '<div class="alh-choices" role="group" aria-label="Antwortmöglichkeiten"></div>' +
        '<select class="alh-native-select" aria-hidden="true" tabindex="-1"><option value="">Wählen:</option></select>' +
        '<input class="alh-answer-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Deine Antwort" placeholder="Antwort eingeben" />' +
        '<div class="alh-actions">' +
        '<button type="button" data-id="' + esc(lab.id) + '" class="log-button alh-btn alh-btn-check">Antwort prüfen</button>' +
        '</div>' +
        '<div class="alh-result" role="status" aria-live="polite"></div>' +
        '<div class="alh-far-hint"></div>' +
        '</div></div>' +
        '<div class="alh-progress" data-adventure="' + esc(lab.adventure_id || "") + '"></div>' +
        '</div>' +
        '<button type="button" class="alh-sheet-tolist" data-goto-list="' + esc(lab.id) + '">In der Liste anzeigen</button>';
    const wrapper = c;
    wrapper.dataset.distance = distance;
    // Same multiple choice options as in the list.
    const select = c.querySelector("select");
    if (lab.choices) {
        if (["blue", "red"].includes(lab.color)) {
            const o = document.createElement("option");
            o.value = "";
            o.textContent = "Andere:";
            select.appendChild(o);
        }
        lab.choices.split("\n").forEach(x => {
            const o = document.createElement("option");
            o.textContent = x;
            o.value = Helper.normaliseChoice(x);
            select.appendChild(o);
        });
    }
    Helper.renderChoicesIn(lab, c.querySelector(".answer"));
    if (saved && saved.status) Helper.showResult(lab.id, saved.status, true);
    Helper.updateAnswerState(lab.id);
    Helper.updateProgressViews();
}

function renderError(lab, id) {
    const c = document.getElementById("alh-sheet-content");
    c.innerHTML = headHtml(lab || {id}) +
        (lab && lab.id ? arrivalHtml(lab) + primaryOpenHtml(lab) : "") +
        '<div class="alh-result offline alh-sheet-error">Die Station konnte nicht geladen werden. Bitte prüfe deine Internetverbindung.</div>' +
        '<button type="button" class="alh-btn alh-btn-open" data-retry="' + esc(id) + '">Erneut versuchen</button>';
}

function openSheet(ids) {
    ids = (ids || []).filter(Boolean);
    if (!ids.length) return;
    currentGroup = ids;
    sheet().classList.remove("hidden");
    document.body.classList.add("alh-sheet-open");
    resizeMapForPanel();
    const firstOpen = ids.find(id => !isDone(id)) || ids[0];
    showStation(ids.length > 1 && currentId && ids.includes(currentId) ? currentId : firstOpen);
}

function showStation(id) {
    currentId = id;
    const token = ++loadToken;
    const lab = labById(id);
    renderPicker();
    renderLoading(lab);
    sheet().scrollTop = 0;
    Labs.getDetail(id)
        .then(detail => {
            if (token !== loadToken) return;
            ensureListNode(detail);
            if (document.getElementById("id" + id)) {
                try { Labs.showDetail(detail); } catch (err) { console.warn(err); }
            }
            renderStation(detail);
            renderPicker();
        })
        .catch(err => {
            if (token !== loadToken) return;
            console.warn("Station details could not be loaded", err);
            renderError(lab, id);
        });
}

function resizeMapForPanel() {
    // Desktop: the station panel sits beside the map.
    if (!window.matchMedia("(min-width: 900px)").matches || !Map.map) return;
    window.setTimeout(() => {
        Map.map.invalidateSize({pan: false});
    }, 0);
}

document.addEventListener("alh-detail-updated", e => {
    const id = e.detail && e.detail.id;
    if (!id || id !== currentId || sheet().classList.contains("hidden")) return;
    const content = document.getElementById("alh-sheet-content");
    if (!content.querySelector(".answer")) return;
    const lab = labById(id);
    if (!lab) return;
    const active = document.activeElement;
    if (active && content.contains(active) && active.matches("input")) {
        content.querySelector(".challenge").innerHTML = lab.question || "";
        return;
    }
    const scroll = sheet().scrollTop;
    renderStation(lab);
    sheet().scrollTop = scroll;
});

function closeSheet() {
    sheet().classList.add("hidden");
    document.body.classList.remove("alh-sheet-open");
    resizeMapForPanel();
    currentId = null;
    loadToken++;
}

document.addEventListener("alh-open-sheet", (e) => openSheet(e.detail && e.detail.ids));

document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#alh-sheet-close")) {
        closeSheet();
        return;
    }
    const pick = t.closest("[data-pick]");
    if (pick) {
        showStation(pick.dataset.pick);
        return;
    }
    const retry = t.closest("[data-retry]");
    if (retry) {
        showStation(retry.dataset.retry);
        return;
    }
    const toList = t.closest("[data-goto-list]");
    if (toList) {
        const id = toList.dataset.gotoList;
        closeSheet();
        Labs.openLab(id);
        return;
    }
    if (t.closest("#alh-area-search")) {
        Map.searchArea();
        return;
    }
    if (t.closest("#alh-my-position")) {
        const lat = parseFloat(localStorage.getItem("current_latitude"));
        const lng = parseFloat(localStorage.getItem("current_longitude"));
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            Map.goTo(lat, lng, Math.max(Map.map.getZoom(), 13));
        } else {
            Map.setStatus("Dein Standort ist noch nicht bekannt. Bitte erlaube den Standortzugriff.", true);
        }
        return;
    }
    const place = t.closest("[data-place-lat]");
    if (place) {
        choosePlace(+place.dataset.placeLat, +place.dataset.placeLon, place.dataset.placeName);
    }
});

// Refresh pins and picker when progress changes.
document.addEventListener("alh-progress", () => {
    Map.refreshPins();
    if (!sheet().classList.contains("hidden")) renderPicker();
});

// Close the sheet when switching to another view.
["symbol-labs", "symbol-map", "symbol-settings", "symbol-page"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => {
        if (id !== "symbol-map" && el.checked) closeSheet();
    });
});

// Place search (Nominatim). Only on button press or Enter, never while typing.
let lastSearch = 0;
async function searchPlace(query) {
    const results = document.getElementById("alh-place-results");
    query = (query || "").trim();
    if (!query) return;
    const now = Date.now();
    if (now - lastSearch < 1100) return;
    lastSearch = now;
    results.classList.remove("hidden");
    results.innerHTML = '<div class="alh-place-info">Ort wird gesucht …</div>';
    try {
        const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=de&q=" + encodeURIComponent(query);
        const res = await fetch(url, { headers: { "Accept": "application/json" } });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const list = await res.json();
        if (!Array.isArray(list) || !list.length) {
            results.innerHTML = '<div class="alh-place-info">Kein Ort gefunden. Bitte anders schreiben.</div>';
            return;
        }
        results.innerHTML = list.map(p => {
            const name = p.display_name || p.name || query;
            return '<button type="button" class="alh-place" role="option" data-place-lat="' + esc(p.lat) + '" data-place-lon="' + esc(p.lon) + '" data-place-name="' + esc(name.split(",")[0]) + '">' + esc(name) + '</button>';
        }).join("") + '<button type="button" class="alh-place alh-place-cancel" data-place-close="1">Abbrechen</button>';
    } catch (err) {
        console.warn("Place search failed", err);
        results.innerHTML = '<div class="alh-place-info">Die Ortssuche geht gerade nicht. Bitte prüfe das Internet.</div>';
    }
}

function choosePlace(lat, lng, name) {
    const results = document.getElementById("alh-place-results");
    results.classList.add("hidden");
    results.innerHTML = "";
    closeSheet();
    Map.setStatus("Ort: " + (name || ""));
    Map.goTo(lat, lng, 13);
}

// The map tools are loaded later, so listen on the document.
document.addEventListener("submit", (e) => {
    if (e.target && e.target.id === "alh-place-form") {
        e.preventDefault();
        searchPlace(document.getElementById("alh-place-input").value);
    }
});
document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("[data-place-close]")) {
        const results = document.getElementById("alh-place-results");
        results.classList.add("hidden");
        results.innerHTML = "";
    }
});

// One time: old default block size 5 km becomes 15 km, unless the user chose another value.
try {
    if (!localStorage.getItem("alh_block_default_15")) {
        if (localStorage.getItem("setting-block-size") === "5") {
            localStorage.setItem("setting-block-size", "15");
            const el = document.getElementById("block-size");
            if (el) el.value = "15";
        }
        localStorage.setItem("alh_block_default_15", "1");
    }
} catch (err) {
    console.warn(err);
}

export { openSheet, closeSheet };

window.addEventListener("resize", resizeMapForPanel);
window.addEventListener("resize", () => {
    if (Map.map) Map.map.invalidateSize({pan: false});
});

function placeDesktopPanel() {
    const main = document.querySelector("main");
    const panel = document.getElementById("alh-sheet");
    if (!main || !panel || !window.matchMedia("(min-width: 900px)").matches) {
        if (panel) {
            panel.style.removeProperty("right");
            panel.style.removeProperty("--alh-sheet-top");
        }
        return;
    }
    const rect = main.getBoundingClientRect();
    panel.style.setProperty("--alh-sheet-top", rect.top + "px");
    panel.style.right = Math.max(0, window.innerWidth - rect.right) + "px";
}
new MutationObserver(placeDesktopPanel).observe(document.body, {attributes: true, attributeFilter: ["class"]});
window.addEventListener("resize", placeDesktopPanel);
window.addEventListener("load", placeDesktopPanel);

function arrivalTop(lab) { return arrivalHtml(lab) + primaryOpenHtml(lab); }

// Version 1.0.4: open the nearest unfinished station on arrival, using real GPS.
const AUTO_KEY = "alh_auto_open";
let liveFix = null;
let typingAt = 0;
let typingField = null;
let autoTimer = null;
let arrivalId = null;
const handledArrivals = new Set();

function autoEnabled() {
    try { return localStorage.getItem(AUTO_KEY) !== "off"; } catch { return true; }
}

function primaryOpenHtml(lab) {
    return '<div class="alh-primary-open" data-primary="' + esc(lab.id) + '">' +
        '<button type="button" data-id="' + esc(lab.id) + '" class="alh-open-button alh-btn alh-btn-official">In Adventure Lab öffnen</button>' +
        '<div class="alh-primary-info">Hier direkt in der offiziellen App antworten.</div>' +
        '<div class="alh-primary-feedback" role="status" aria-live="polite"></div>' +
        '</div>';
}

function arrivalHtml(lab) {
    return arrivalId && arrivalId === lab.id
        ? '<div class="alh-arrival" role="status">Du bist bei: ' + esc(lab.title || "Station") + '</div>'
        : "";
}

document.addEventListener("click", e => {
    const t = e.target;
    if (!t || !t.closest) return;
    const toggle = t.closest("[data-toggle-answer]");
    if (toggle) {
        const area = sheet().querySelector(".alh-sheet-answer-wrap");
        if (area) {
            const show = area.classList.contains("hidden");
            area.classList.toggle("hidden", !show);
            toggle.setAttribute("aria-expanded", String(show));
            toggle.textContent = show ? "Antwortfeld ausblenden" : "Antwort hier eintragen";
        }
    }
});

document.addEventListener("alh-opened-official", e => {
    const d = e.detail || {};
    const area = sheet().querySelector(".alh-primary-open");
    if (!area || area.dataset.primary !== d.id) return;
    const box = area.querySelector(".alh-primary-feedback");
    box.textContent = "";
    if (d.answer) {
        box.textContent = d.copied
            ? "Deine gespeicherte Antwort ist kopiert."
            : "Kopieren hat nicht geklappt. Deine Antwort: " + d.answer;
    }
    if (!d.opened) {
        const a = document.createElement("a");
        a.href = d.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.className = "alh-primary-link";
        a.textContent = "Hier tippen, um Adventure Lab zu öffnen";
        box.appendChild(a);
    }
});

function isTyping(targetId) {
    const active = document.activeElement;
    const check = field => {
        if (!field || !document.contains(field)) return false;
        if (!field.matches("textarea, select, input.alh-answer-input, #alh-place-input, input[type='text'], input[type='search']")) return false;
        const box = field.closest(".answer");
        if (box && box.dataset.stage === targetId) {
            // Preserve the same station if the user is typing there in the list:
            // switching views would still interrupt typing.
        }
        return true;
    };
    if (check(active)) {
        // A focused field counts as typing while the user is actively using it.
        if (Date.now() - typingAt < 30000 || active === typingField) {
            if (Date.now() - typingAt < 30000) return true;
        }
        if (active.classList.contains("alh-answer-input") && typingField === active && Date.now() - typingAt < 60000) return true;
    }
    return false;
}

document.addEventListener("input", e => {
    const f = e.target;
    if (f && f.matches && f.matches("input, textarea, select")) {
        typingAt = Date.now();
        typingField = f;
    }
});

document.addEventListener("focusout", () => {
    window.setTimeout(() => evaluateArrival(), 100);
});

function stationDistance(lab) {
    if (!liveFix || !lab) return Infinity;
    const lat = parseFloat(lab.location_latitude);
    const lng = parseFloat(lab.location_longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Infinity;
    return distanceMeters(liveFix.lat, liveFix.lng, lat, lng);
}

function evaluateArrival() {
    if (!liveFix || document.hidden) return;
    const labs = Labs.labs || [];
    const byId = new globalThis.Map(labs.map(l => [l.id, l]));

    // Reset an arrival when the user has moved away.
    for (const id of Array.from(handledArrivals)) {
        const lab = byId.get(id) || Helper.loadDetail(id);
        if (!lab) continue;
        const radius = parseFloat(lab.geofencing_radius);
        const d = stationDistance(lab);
        if (!Number.isFinite(radius) || d > radius + 15) handledArrivals.delete(id);
    }
    if (arrivalId) {
        const lab = labById(arrivalId);
        const radius = lab ? parseFloat(lab.geofencing_radius) : NaN;
        if (!lab || !Number.isFinite(radius) || stationDistance(lab) > radius + 15) {
            arrivalId = null;
            sheet().querySelectorAll(".alh-arrival").forEach(el => el.remove());
        }
    }
    if (!autoEnabled()) return;

    const inRange = [];
    for (const lab of labs) {
        const radius = parseFloat(lab.geofencing_radius);
        const d = stationDistance(lab);
        if (Number.isFinite(radius) && d <= radius && !isDone(lab.id)) {
            const saved = Helper.getStage(lab.id);
            // Respect stations the server already reports as completed.
            if (lab.color === "yellow" && !(saved && saved.status !== "correct")) continue;
            inRange.push({lab, d});
        }
    }
    inRange.sort((a, b) => a.d - b.d);
    const next = inRange.find(x => !handledArrivals.has(x.lab.id));
    if (!next) return;

    const id = next.lab.id;
    if (isTyping(id)) {
        if (!autoTimer) {
            autoTimer = window.setTimeout(() => {
                autoTimer = null;
                evaluateArrival();
            }, 1000);
        }
        return;
    }

    // One opening for this arrival. Other stations at the same spot are offered
    // in the same panel instead of opening one after another.
    handledArrivals.add(id);
    const others = inRange.filter(x => x.lab.id !== id).map(x => x.lab.id);
    others.forEach(other => handledArrivals.add(other));
    arrivalId = id;

    const mapRadio = document.getElementById("symbol-map");
    if (mapRadio && !mapRadio.checked) {
        mapRadio.checked = true;
        mapRadio.dispatchEvent(new Event("change", {bubbles: true}));
    }
    document.getElementById("symbol-menu").checked = false;

    const alreadyOpen = !sheet().classList.contains("hidden") && currentId === id;
    if (alreadyOpen) {
        if (!sheet().querySelector(".alh-arrival")) {
            document.getElementById("alh-sheet-content").insertAdjacentHTML("afterbegin", arrivalHtml(next.lab));
        }
    } else {
        currentId = id;
        openSheet([id, ...others]);
    }
    // Bring the reached station into view if the map shows another area.
    window.setTimeout(() => {
        if (!Map.map || currentId !== id || sheet().classList.contains("hidden")) return;
        try {
            Map.map.invalidateSize({pan: false});
            const ll = window.L.latLng(+next.lab.location_latitude, +next.lab.location_longitude);
            if (!Map.map.getBounds().pad(-0.1).contains(ll)) {
                Map.map.panTo(ll, {animate: false});
            }
        } catch (err) {
            console.warn("Map could not show the station", err);
        }
    }, 100);

    try {
        if (navigator.vibrate) navigator.vibrate(150);
    } catch {}

    // Some browsers allow opening the official app automatically.
    // iPhone normally blocks this, so the large button always remains available.
    try {
        const url = Helper.labLink(next.lab);
        const saved = Helper.getStage(id);
        if (saved && saved.answer) {
            // Reuse the existing action, which also copies the saved answer.
            Helper.openInAdventureLab(id, next.lab);
        } else {
            window.open(url, "_blank");
        }
    } catch (err) {
        console.warn("Official app could not be opened automatically", err);
    }
}

document.addEventListener("alh-gps", e => {
    liveFix = e.detail;
    evaluateArrival();
});
document.addEventListener("alh-labs-shown", () => {
    if (liveFix) evaluateArrival();
});
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) evaluateArrival();
});

function syncAutoSwitch() {
    const sw = document.getElementById("alh-auto-open");
    if (!sw) return;
    const on = autoEnabled();
    sw.checked = on;
    const state = document.getElementById("alh-auto-open-state");
    if (state) state.textContent = on ? "Ein" : "Aus";
}
document.addEventListener("change", e => {
    if (e.target && e.target.id === "alh-auto-open") {
        try { localStorage.setItem(AUTO_KEY, e.target.checked ? "on" : "off"); } catch {}
        syncAutoSwitch();
        if (e.target.checked) evaluateArrival();
    }
});
new MutationObserver(() => {
    const sw = document.getElementById("alh-auto-open");
    if (sw && !sw.dataset.ready) {
        sw.dataset.ready = "1";
        syncAutoSwitch();
    }
}).observe(document.getElementById("settings"), {childList: true, subtree: true});
syncAutoSwitch();
