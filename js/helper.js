// Adventure Labs Helfer: answering, local progress and "open in Adventure Lab".
// Added on top of Power Walk Adventure by Friends of the Heron (EUPL 1.2).
import i18n from "./i18n.js";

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
        try {
            localStorage.setItem(DETAIL_PREFIX + lab.id, JSON.stringify(lab));
        } catch (err) {
            console.warn("detail not saved", err);
        }
    },

    loadDetail(id) {
        try {
            const raw = localStorage.getItem(DETAIL_PREFIX + id);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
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

    getAnswer(id) {
        // Prefer the map sheet when the answer is being given there.
        const sheetBox = this.sheetBox(id);
        const fromSheet = this.readBox(sheetBox);
        if (fromSheet) return fromSheet;
        const node = this.stageElement(id);
        if (node) return this.readBox(node.querySelector(".answer"));
        if (sheetBox) return "";
        return (this.getStage(id) || {}).answer || "";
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
        this.saveStage(button.dataset.id, { answer: button.dataset.value, answer_label: button.textContent });
        this.syncBoxes(button.dataset.id, box);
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
            if (input && saved.answer && !matched && !input.value) input.value = saved.answer;
            if (saved.status) this.showResult(id, saved.status, true);
        }
        this.markNode(id, node);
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
            status,
            adventure_id: lab ? lab.adventure_id : undefined,
            adventure: lab ? lab.adventure : undefined,
            title: lab ? lab.title : undefined,
            nr: lab ? lab._nr : undefined,
        });
        this.showResult(id, status);
        this.markNode(id);
        this.updateProgressViews();
        return status;
    },

    labelFor(id, answer) {
        for (const box of this.boxes(id)) {
            const b = Array.from(box.querySelectorAll(".alh-choice")).find(x => x.dataset.value === answer);
            if (b) return b.textContent;
        }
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

    async openInAdventureLab(id, lab) {
        const answer = this.getAnswer(id);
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
