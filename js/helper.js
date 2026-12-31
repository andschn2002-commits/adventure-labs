// Adventure Labs Helfer: answering, local progress and "open in Adventure Lab".
// Added on top of Power Walk Adventure by Friends of the Heron (EUPL 1.2).
import i18n from "./i18n.js";
import Cache, { distanceMeters } from "./lab-cache.js";

const PROGRESS_KEY = "alh_progress_v1";
const DETAIL_PREFIX = "alh_detail_";

const t = (key, fallback) => (i18n.translations && i18n.translations[key]) || fallback;

const Helper = {
    readProgress() {
        try {
            return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {};
        } catch {
            return {};
        }
    },

    writeProgress(progress) {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    },

    getStage(id) {
        return this.readProgress()[id] || null;
    },

    saveStage(id, values) {
        const progress = this.readProgress();
        progress[id] = { ...(progress[id] || {}), ...values, updated: Date.now() };
        this.writeProgress(progress);
        return progress[id];
    },

    saveDetail(lab) {
        Cache.saveDetail(lab);
    },

    loadDetail(id) {
        return Cache.getDetail(id);
    },

    labLookup: null,

    // Checking an answer on the server is only possible at the station.
    canCheck(id) {
        let lab = this.labLookup ? this.labLookup(id) : null;
        if (!lab) lab = Cache.getDetail(id);
        if (!lab) return false;
        let latRaw, lngRaw;
        try {
            latRaw = localStorage.getItem("current_latitude");
            lngRaw = localStorage.getItem("current_longitude");
        } catch {
            return false;
        }
        if (latRaw === null || lngRaw === null || latRaw === "" || lngRaw === "") return false;
        const lat = parseFloat(latRaw), lng = parseFloat(lngRaw);
        const slat = parseFloat(lab.location_latitude), slng = parseFloat(lab.location_longitude);
        const radius = parseFloat(lab.geofencing_radius);
        if (![lat, lng, slat, slng, radius].every(Number.isFinite)) return false;
        return distanceMeters(lat, lng, slat, slng) <= radius;
    },

    isNote(saved) {
        return !!(saved && saved.answer && (saved.note || !saved.status || saved.status === "unchecked"));
    },

    saveLocalAnswer(id, answer, extra = {}) {
        const far = !this.canCheck(id);
        const before = this.getStage(id) || {};
        const hadNote = this.isNote(before);
        const values = {answer, answer_label: answer ? this.labelFor(id, answer) : "", ...extra};
        if (far) {
            values.note = !!answer;
            // A changed note has not been checked yet.
            if (before.status && before.status !== "correct" && before.answer !== answer) values.status = null;
        } else if (before.note && before.answer !== answer) {
            values.note = false;
        }
        try {
            this.saveStage(id, values);
        } catch (err) {
            console.warn("Answer could not be saved", err);
            this.boxes(id).forEach(box => {
                this.ensureNoteHint(box);
                box.querySelector(".alh-note-hint").textContent = "Speichern hat nicht geklappt. Bitte prüfe den Speicherplatz.";
                box.querySelector(".alh-note-hint").classList.remove("hidden");
            });
            return false;
        }
        this.updateAnswerState(id);
        const node = this.stageElement(id);
        if (node) this.markListNote(id, node);
        if (hadNote !== this.isNote(this.getStage(id))) {
            document.dispatchEvent(new CustomEvent("alh-progress"));
        }
        return true;
    },

    ensureNoteHint(box) {
        let hint = box.querySelector(".alh-note-hint");
        if (!hint) {
            hint = document.createElement("div");
            hint.className = "alh-note-hint hidden";
            hint.setAttribute("role", "status");
            const actions = box.querySelector(".alh-actions");
            if (actions) actions.before(hint);
            else box.appendChild(hint);
        }
        return hint;
    },

    updateAnswerState(id, node = null) {
        const boxes = this.boxes(id);
        const sheetBox = this.sheetBox(id);
        const saved = this.getStage(id);
        const near = this.canCheck(id);
        boxes.forEach(box => {
            const button = box.querySelector(".log-button");
            if (button) {
                button.removeAttribute("data-i18n-key");
                const label = near ? "Antwort prüfen" : "Notiz speichern";
                // Keep the translation marker that the original app adds after the text.
                const first = Array.from(button.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
                if (first) {
                    if (first.textContent !== label) first.textContent = label;
                } else button.prepend(document.createTextNode(label));
            }
            const label = box.querySelector(".alh-question-label");
            if (label) {
                label.removeAttribute("data-i18n-key");
                const text = near ? "Deine Antwort" : "Deine Notiz";
                const first = Array.from(label.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
                if (first) {
                    if (first.textContent !== text) first.textContent = text;
                } else label.prepend(document.createTextNode(text));
            }
            const hint = this.ensureNoteHint(box);
            const show = !near;
            const text = saved && saved.answer
                ? "Gespeichert als Notiz. Prüfen geht vor Ort."
                : "Du bist noch nicht an dieser Station. Du kannst deine Antwort schon als Notiz speichern.";
            if (hint.textContent !== text) hint.textContent = text;
            hint.classList.toggle("hidden", !show);
            box.classList.toggle("alh-note-mode", show);
        });
        if (sheetBox) {
            const n = document.getElementById("id" + id);
            const wrapper = document.getElementById("alh-sheet-content");
            if (n && wrapper) wrapper.dataset.distance = n.dataset.distance ?? "";
        }
    },

    markListNote(id, node) {
        const title = node.querySelector(".title");
        if (!title) return;
        const has = this.isNote(this.getStage(id));
        let badge = title.querySelector(".alh-note-badge");
        if (has && !badge) {
            badge = document.createElement("span");
            badge.className = "alh-note-badge";
            badge.textContent = "✎ Notiz";
            badge.title = "Notiz gespeichert";
            title.appendChild(badge);
        } else if (!has && badge) {
            badge.remove();
        }
    },

    stageElement(id) {
        return document.getElementById("id" + id);
    },

    // The answer box on the map sheet, if it currently shows this station.
    sheetBox(id) {
        const sheet = document.getElementById("alh-sheet");
        if (!sheet || sheet.classList.contains("hidden")) return null;
        const box = sheet.querySelector(".answer");
        return box && box.dataset.stage === id ? box : null;
    },

    // All answer boxes (list and map sheet) for one station.
    boxes(id) {
        return Array.from(document.querySelectorAll(".answer")).filter(b => b.dataset.stage === id);
    },

    // Same normalisation the original app uses for multiple choice values.
    normaliseChoice(text) {
        return text
            .replace(/\s/g, "")
            .toLowerCase()
            .replace("\u2013", "-")
            .replace("\u2014", "-")
            .replace("\u2018", "'")
            .replace("\u2019", "'")
            .replace("\u201C", '"')
            .replace("\u201D", '"');
    },

    readBox(box) {
        if (!box) return "";
        const selected = box.querySelector(".alh-choice.selected");
        const input = box.querySelector("input.alh-answer-input");
        if (selected && (!input || input.classList.contains("hidden") || !input.value.trim())) {
            return selected.dataset.value;
        }
        if (input && input.value.trim()) return input.value.trim();
        const select = box.querySelector("select");
        return (select && select.value) || (selected ? selected.dataset.value : "");
    },

    getAnswer(id, sourceBox = null) {
        if (sourceBox) {
            const value = this.readBox(sourceBox);
            if (value) return value;
            const saved = this.getStage(id);
            if (saved && saved.hasOwnProperty("answer")) return saved.answer || "";
        }
        const saved = this.getStage(id);
        // Prefer the map sheet when the answer is being given there.
        const sheetBox = this.sheetBox(id);
        const fromSheet = this.readBox(sheetBox);
        if (fromSheet) return fromSheet;
        if (saved && saved.hasOwnProperty("answer")) return saved.answer || "";
        const node = this.stageElement(id);
        if (node) return this.readBox(node.querySelector(".answer"));
        return "";
    },

    // Builds big choice buttons from the (hidden) original select.
    renderChoices(lab, node) {
        this.renderChoicesIn(lab, node.querySelector(".answer"));
        const sheetBox = this.sheetBox(lab.id);
        if (sheetBox) this.renderChoicesIn(lab, sheetBox);
    },

    renderChoicesIn(lab, box) {
        if (!box) return;
        const select = box.querySelector("select");
        const input = box.querySelector("input.alh-answer-input");
        const holder = box.querySelector(".alh-choices");
        holder.innerHTML = "";
        const hasChoices = !!lab.choices;
        box.classList.toggle("has-choices", hasChoices);
        if (hasChoices) {
            Array.from(select.options)
                .filter(o => o.value !== "")
                .forEach(o => {
                    const b = document.createElement("button");
                    b.type = "button";
                    b.className = "alh-choice";
                    b.dataset.value = o.value;
                    b.dataset.id = lab.id;
                    b.textContent = o.textContent;
                    holder.appendChild(b);
                });
            const allowOther = ["blue", "red"].includes(lab.color);
            if (input) input.classList.toggle("hidden", !allowOther);
            if (lab.completion_code) {
                const match = Array.from(holder.children).find(b => b.dataset.value === lab.completion_code);
                if (match) match.classList.add("selected");
            }
        }
        select.classList.add("hidden");
        this.restoreStage(lab.id, box);
        this.updateProgressViews();
    },

    selectChoice(button) {
        const holder = button.parentElement;
        Array.from(holder.children).forEach(b => b.classList.toggle("selected", b === button));
        const box = holder.closest(".answer");
        const select = box.querySelector("select");
        if (select) select.value = button.dataset.value;
        const input = box.querySelector("input.alh-answer-input");
        if (input && !input.classList.contains("hidden")) input.value = "";
        this.saveLocalAnswer(button.dataset.id, button.dataset.value, {answer_label: button.textContent});
        this.boxes(button.dataset.id).forEach(b => this.clearStaleResult(button.dataset.id, b));
        this.syncBoxes(button.dataset.id, box);
    },

    clearStaleResult(id, box) {
        const saved = this.getStage(id) || {};
        if (!this.canCheck(id) && saved.status !== "correct") {
            const res = box.querySelector(".alh-result");
            if (res) {
                res.className = "alh-result";
                res.textContent = "";
            }
        }
    },

    // Copies the current answer of one box to the other boxes of the same station.
    syncBoxes(id, source) {
        const saved = this.getStage(id) || {};
        this.boxes(id).forEach(box => {
            if (box === source) return;
            box.querySelectorAll(".alh-choice").forEach(b => b.classList.toggle("selected", b.dataset.value === saved.answer));
            const input = box.querySelector("input.alh-answer-input");
            if (input) {
                const matched = Array.from(box.querySelectorAll(".alh-choice")).some(b => b.dataset.value === saved.answer);
                input.value = saved.answer && !matched ? saved.answer : "";
            }
            const select = box.querySelector("select");
            if (select && saved.answer) select.value = saved.answer;
        });
    },

    restoreStage(id, node = null) {
        node = node || this.stageElement(id);
        if (!node) return;
        const saved = this.getStage(id);
        const lab = node;
        if (saved) {
            const input = node.querySelector("input.alh-answer-input");
            const choices = node.querySelectorAll(".alh-choice");
            let matched = false;
            choices.forEach(b => {
                const on = b.dataset.value === saved.answer;
                b.classList.toggle("selected", on);
                matched ||= on;
            });
            if (input && saved.hasOwnProperty("answer")) {
                const value = saved.answer && !matched ? saved.answer : "";
                if (document.activeElement !== input || input.value.trim() !== value) input.value = value;
            } else if (input && saved.answer && !matched && !input.value) input.value = saved.answer;
            if (saved.status) this.showResult(id, saved.status, true);
        }
        this.markNode(id, node);
        this.updateAnswerState(id, node);
    },

    markNode(id, node = null) {
        node = node || this.stageElement(id);
        const sheetBox = this.sheetBox(id);
        if (sheetBox) {
            const sv = this.getStage(id);
            sheetBox.closest(".alh-sheet").classList.toggle("alh-done", !!(sv && sv.status === "correct"));
        }
        if (!node) return;
        const saved = this.getStage(id);
        const done = !!(saved && saved.status === "correct");
        node.classList.toggle("alh-done", done);
        const lab = node.querySelector(".lab");
        if (lab) lab.classList.toggle("alh-done", done);
        this.markListNote(id, node);
    },

    showResult(id, status, restored = false) {
        this.boxes(id).forEach(box => this.showResultIn(box.querySelector(".alh-result"), id, status, restored));
    },

    showResultIn(res, id, status, restored = false) {
        if (!res) return;
        res.className = "alh-result " + status;
        const saved = this.getStage(id) || {};
        if (status === "correct") {
            res.textContent = "\u2713 " + t("alh-correct", "Richtig! Diese Station ist geschafft.");
        } else if (status === "wrong") {
            res.textContent = "\u2717 " + t("alh-wrong", "Leider falsch. Versuche es noch einmal.");
        } else if (status === "almost") {
            res.textContent = t("alh-almost", "Fast richtig. Prüfe deine Antwort noch einmal.");
        } else if (status === "offline") {
            res.textContent = t("alh-offline", "Keine Verbindung. Deine Antwort ist gespeichert. Prüfe sie später oder in der Adventure Lab App.");
        } else if (status === "empty") {
            res.textContent = t("alh-empty", "Bitte gib zuerst eine Antwort ein.");
        } else {
            res.textContent = "";
        }
        if (restored && saved.answer_label && status === "correct") {
            res.textContent += " (" + saved.answer_label + ")";
        }
    },

    // Called by app.js after the existing answer check returned.
    recordCheck(id, result, answer, lab) {
        let status;
        switch (result) {
            case 0:
            case 3:
                status = "correct";
                break;
            case 2:
                status = "almost";
                break;
            default:
                status = "wrong";
        }
        const label = this.labelFor(id, answer);
        this.saveStage(id, {
            answer,
            answer_label: label,
            note: false,
            status,
            adventure_id: lab ? lab.adventure_id : undefined,
            adventure: lab ? lab.adventure : undefined,
            title: lab ? lab.title : undefined,
            nr: lab ? lab._nr : undefined,
        });
        this.showResult(id, status);
        this.markNode(id);
        this.updateAnswerState(id);
        this.updateProgressViews();
        return status;
    },

    labelFor(id, answer) {
        for (const box of this.boxes(id)) {
            const b = Array.from(box.querySelectorAll(".alh-choice")).find(x => x.dataset.value === answer);
            if (b) return b.textContent;
        }
        const saved = this.getStage(id);
        if (saved && saved.answer === answer && saved.answer_label) return saved.answer_label;
        return answer;
    },

    recordOffline(id, answer, lab) {
        this.saveStage(id, {
            answer,
            answer_label: this.labelFor(id, answer),
            status: (this.getStage(id) || {}).status === "correct" ? "correct" : "unchecked",
            adventure_id: lab ? lab.adventure_id : undefined,
        });
        this.showResult(id, "offline");
        this.updateProgressViews();
    },

    updateProgressViews() {
        const progress = this.readProgress();
        const nodes = Array.from(document.querySelectorAll("#labs-holder > [id^='id']"));
        const byAdventure = {};
        nodes.forEach(node => {
            const id = node.id.slice(2);
            const p = node.querySelector(".alh-progress");
            const adv = p ? p.dataset.adventure : "";
            byAdventure[adv] ||= { total: 0, done: 0, nodes: [] };
            byAdventure[adv].total++;
            if (progress[id] && progress[id].status === "correct") byAdventure[adv].done++;
            byAdventure[adv].nodes.push(p);
            this.markNode(id, node);
        });
        Object.values(byAdventure).forEach(a => {
            a.nodes.forEach(p => {
                if (!p) return;
                p.textContent = t("alh-progress-lab", "Fortschritt in diesem Adventure Lab:") + " " + a.done + " " + t("alh-of", "von") + " " + a.total;
                const bar = document.createElement("span");
                bar.className = "alh-bar";
                const fill = document.createElement("span");
                fill.style.width = (a.total ? Math.round(100 * a.done / a.total) : 0) + "%";
                bar.appendChild(fill);
                p.appendChild(bar);
            });
        });
        document.dispatchEvent(new CustomEvent("alh-progress"));
        const summary = document.getElementById("alh-summary");
        if (summary && nodes.length) {
            const done = nodes.filter(n => progress[n.id.slice(2)] && progress[n.id.slice(2)].status === "correct").length;
            const advs = Object.keys(byAdventure).length;
            summary.textContent = nodes.length + " " + t("alh-stages", "Stationen") + " " + t("alh-in", "in") + " " + advs + " Adventure Labs. " +
                t("alh-done", "Geschafft:") + " " + done + " " + t("alh-of", "von") + " " + nodes.length + ".";
        }
    },

    // Public share link of the Adventure Lab, as delivered by the data source.
    labLink(lab) {
        let link = (lab && lab.firebase_dynamic_link) || "";
        link = link.trim();
        if (!link && lab && lab.adventure_id) link = "https://labs.geocaching.com/goto/" + lab.adventure_id;
        if (link.startsWith("://")) link = "https" + link;
        if (link.startsWith("http://")) link = "https://" + link.slice(7);
        if (!/^https:\/\//.test(link)) link = "https://labs.geocaching.com/goto/" + link.replace(/^\/+/, "");
        return link;
    },

    async copyText(text) {
        if (!text) return false;
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch (err) {
            console.warn("clipboard API failed", err);
        }
        try {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            ta.setSelectionRange(0, text.length);
            const ok = document.execCommand("copy");
            ta.remove();
            return ok;
        } catch {
            return false;
        }
    },

    async openInAdventureLab(id, lab, sourceBox = null) {
        const answer = this.getAnswer(id, sourceBox);
        const url = this.labLink(lab);
        // Start copying while this page still has focus, then open synchronously
        // inside the click so popup blockers allow the new window.
        const copyPromise = this.copyText(answer ? this.labelFor(id, answer) : "");
        const win = window.open(url, "_blank");
        const copied = await copyPromise;
        if (answer) {
            this.saveStage(id, { answer, answer_label: this.labelFor(id, answer), adventure_id: lab ? lab.adventure_id : undefined });
        }
        const results = this.boxes(id).map(b => b.querySelector(".alh-result")).filter(Boolean);
        let res = results[0] || null;
        results.forEach(res => {
            res.className = "alh-result copied";
            if (!answer) {
                res.textContent = t("alh-open-no-answer", "Adventure Lab wird geöffnet. Du hast noch keine Antwort eingegeben.");
            } else if (copied) {
                res.textContent = t("alh-copied", "Antwort ist kopiert. In der Adventure Lab App einfügen.");
            } else {
                res.textContent = t("alh-copy-failed", "Kopieren hat nicht geklappt. Bitte kopiere deine Antwort selbst:") + " " + this.labelFor(id, answer);
            }
        });
        if (!win) {
            // Popup blocked: show a normal link the user can tap.
            results.forEach(res => {
                const a = document.createElement("a");
                a.href = url;
                a.target = "_blank";
                a.rel = "noopener";
                a.textContent = " " + t("alh-open-link", "Hier tippen zum Öffnen");
                res.appendChild(a);
            });
        }
        return { url, copied, answer };
    },
};

export default Helper;
