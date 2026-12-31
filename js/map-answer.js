// Adventure Labs Helfer 1.0.2: answer stations directly from the map,
// switch between Karte and Liste, search places worldwide.
// Built on Power Walk Adventure by Friends of the Heron (EUPL 1.2).
import Labs from "./labs.js";
import Map from "./map.js";
import Helper from "./helper.js";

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
    c.innerHTML = headHtml(lab) + '<div class="alh-sheet-loading">Station wird geladen …</div>';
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
    c.innerHTML = headHtml(lab) +
        '<div class="lab border-' + esc(color) + ' alh-sheet-lab" data-sheet-lab="' + esc(lab.id) + '">' +
        (desc ? '<div class="description">' + desc + '</div>' : "") +
        '<div class="challenge">' + (lab.question || "") + '</div>' +
        '<div class="answer" data-stage="' + esc(lab.id) + '">' +
        '<div class="alh-question-label">Deine Antwort</div>' +
        '<div class="alh-choices" role="group" aria-label="Antwortmöglichkeiten"></div>' +
        '<select class="alh-native-select" aria-hidden="true" tabindex="-1"><option value="">Wählen:</option></select>' +
        '<input class="alh-answer-input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="Deine Antwort" placeholder="Antwort eingeben" />' +
        '<div class="alh-actions">' +
        '<button type="button" data-id="' + esc(lab.id) + '" class="log-button alh-btn alh-btn-check">Antwort prüfen</button>' +
        '<button type="button" data-id="' + esc(lab.id) + '" class="alh-open-button alh-btn alh-btn-open">In Adventure Lab öffnen</button>' +
        '</div>' +
        '<div class="alh-result" role="status" aria-live="polite"></div>' +
        '<div class="alh-far-hint"></div>' +
        '</div>' +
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
