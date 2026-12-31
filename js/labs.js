import config from "./config.js";
import du from "./domutils.js";
import i18n from "./i18n.js";
import Location from "./location.js";
import Map from "./map.js";
import st from "./settings.js";
import Helper from "./helper.js";
import Cache, { cleanLab, distanceMeters } from "./lab-cache.js";

const DETAIL_FIELDS = ["description", "question", "choices", "completion_code", "country", "flag", "journal",
    "median_time_to_complete", "owner", "published_utc", "ratings_average", "ratings_total_count",
    "description_video_you_tube_id"];

function validate(data) {
    if (!data || !Array.isArray(data.labs)) throw new Error("Invalid station data");
    return data;
}

const SAVED_UPDATING = "Gespeicherte Daten, wird aktualisiert …";
const SAVED_OFFLINE = "Gespeicherte Daten. Aktualisieren geht gerade nicht.";


export default class Labs {
    static labs = null;
    static viewToken = 0;
    static localInflight = null;
    static detailInflight = new globalThis.Map();
    static viewingMapArea = false;
    static data_theme = {}

    static blockSize = () => new Promise(resolve =>
        Promise.all([
            st.getSetting("block-size", "15"),
            st.getSetting("hide-logged", ""),
        ]).then(([block_size, hide_logged]) =>
            resolve(Math.max(block_size, 0.001) * (hide_logged ? -1 : +1))
        )
    );

    static appendFromQueryString = (data) => {
        window
            .location
            .search
            .substring(1) // Remove the "?"
            .split("&")
            .reduce((acc, part) => {
                const p = part.split("=");
                if (p[0]) {
                    if ("r" === p[0]) {
                        p[0] = "referrer";
                    }
                    // Only override block_size if its already given
                    if ("block_size" === p[0]) {
                        if (
                            acc.hasOwnProperty("block_size") &&
                            !acc.hasOwnProperty("special")
                        ) {
                            acc.block_size = +p[1];
                        }
                    } else if (
                        ("special" === p[0]) &&
                        acc.hasOwnProperty(decodeURIComponent(p[0]))
                    ) {
                        acc[decodeURIComponent(p[0])] += ";" + decodeURIComponent(p[1])
                    } else {
                        acc[decodeURIComponent(p[0])] = decodeURIComponent(p[1])
                    }
                }
                return acc;
            }, data)
        ;
        return data;
    };

    static getData = (data = null) => new Promise((resolve, reject) => {
        Promise.all([
            // Defaults also apply when the first request starts before settings have loaded.
            st.getSetting("username", ""),
            st.getSetting("password", ""),
            st.getSetting("data-url", ""),
            st.getSetting("friend-bits", document.getElementById("friend-bits")?.dataset.settingDefault ?? "196672"),
            st.getSetting("language", "de"),
        ]).then(([
            username,
            password,
            data_url,
            friend_bits,
            language
        ]) => {
            if (null === data) {
                data = {};
            }
            this.appendFromQueryString(data);
            document
                .querySelector("[data-loading-counter]")
                .dataset
                .loadingCounter++;
            document.dispatchEvent(new MessageEvent("message", {data: "fetch:" + JSON.stringify(data)}));

            data.latitude = data.latitude || localStorage.getItem(config.current_latitude) || 52.0880131;
            data.longitude = data.longitude || localStorage.getItem(config.current_longitude) || 5.1273913;
            data.username = username || "";
            data.password = password || "";
            data.friends = data.friends ?? (friend_bits || 0);
            data.language = language || "en";
            const form_data = new FormData();
            Object.keys(data).forEach(key => form_data.append(key, data[key]));
            fetch(
                data_url || config.data_url,
                {
                    body: form_data,
                    method: "POST",
                    mode: "cors",
                    // Don't wait forever if the data server hangs
                    signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined,
                }
            )
                .then(res => {
                    if (!res.ok) {
                        return reject(new Error("HTTP " + res.status));
                    }
                    if (res.headers.get("content-type").includes("application/json")) {
                        return resolve(res.json());
                    }
                    return resolve(res.text());
                })
                .catch(err => reject(err))
                .finally(data => {
                    document
                        .querySelector("[data-loading-counter]")
                        .dataset
                        .loadingCounter--;
                    return resolve(data)
                })
            ;
        });
    });

    static extraLabProperties = (lab, source) => {
        lab.source = [source];
        lab.position = new Location(lab.location_latitude, lab.location_longitude);
        lab.linear_class = +lab.is_linear ? "linear" : "random";
        lab.theme_formatted = (lab.theme_ids||"0").split(",").map(x =>
            x ? `<div class="flex">
                <div class="theme ${Labs.data_theme[x].name.toLowerCase()}" title="${Labs.data_theme[x].name}"></div>
                <div class="tag" data-i18n-key="theme-${Labs.data_theme[x].name.toLowerCase()}"}">${Labs.data_theme[x].name}</div>
                </div>
        ` : ""
        ).join("");
        // <div class="theme other" ></div><div class="theme architecture" ></div>
        // No return, this is used as a procedure
    }

    static checkLabs = (labs, source) => {
		if (! labs instanceof Array) {
			return;
		}
        document.dispatchEvent(
            new MessageEvent(
                "message",
                {data: `checkLabs(${labs.labs.length}, ${labs.max_labs})`}
            )
        );
        const elem = document.getElementById("icon-"+source);
        if (elem) {
            if (labs.labs.length < labs.max_labs) {
                elem.classList.remove("alert")
            } else {
                elem.classList.add("alert")
            }
        }
    }

    static removeLabs = (labs, source) => {
        if (null === this.labs) { return }
        const ids = labs.labs.map(lab => lab.id);
        this.labs.map(lab => {
            if (ids.includes(lab.id)) {
                if (!lab.source.includes(source)) {
                    lab.source.push(source);
                }
            } else {
                lab.source = lab.source.filter(s => !s.includes(source))
            }
        });
        this.labs = this.labs.filter(lab => lab.source.length)
    }

    static addLabs = (labs, source) => {
        if (null === this.labs) {
            this.labs = [];
        }
        labs.labs.forEach(lab => {
            if (!this.labs.filter(l => l.id === lab.id).length) {
                Labs.extraLabProperties(lab, source);
                this.labs.push(lab);
            }
        })
    }

    // Combine fresh list data with details already loaded on this device.
    static prepare = (data) => {
        validate(data);
        const current = new globalThis.Map((this.labs || []).map(l => [l.id, l]));
        const labs = data.labs.map(raw => {
            const existing = current.get(raw.id);
            const detail = Cache.getDetail(raw.id);
            const merged = {};
            if (detail) {
                for (const f of DETAIL_FIELDS) if (detail[f] !== undefined) merged[f] = detail[f];
            }
            if (existing && existing.hasOwnProperty("description")) {
                for (const f of DETAIL_FIELDS) if (existing[f] !== undefined) merged[f] = existing[f];
            }
            Object.assign(merged, cleanLab(raw));
            if (existing) {
                const source = existing.source && existing.source.length ? existing.source : ["labs"];
                Object.assign(existing, cleanLab(merged));
                Labs.extraLabProperties(existing, source[0]);
                existing.source = source;
                return existing;
            }
            return merged;
        });
        return {...data, labs};
    };

    // Area search (map moved, place search): the new area replaces the old stations,
    // except stations that were opened directly by link.
    static replaceArea = (labs) => {
        labs = this.prepare(labs);
        this.checkLabs(labs, "map");
        const previous = this.labs || [];
        const keep = previous.filter(lab => lab.source && lab.source.includes("id"));
        // A station open in the side panel or being edited stays available.
        previous.forEach(lab => {
            if (keep.includes(lab) || labs.labs.some(l => l.id === lab.id)) return;
            const active = document.activeElement;
            const node = document.getElementById("id" + lab.id);
            const editing = active && active.classList && active.classList.contains("alh-answer-input") &&
                active.closest(".answer")?.dataset.stage === lab.id;
            if (editing && node) keep.push(lab);
        });
        keep.forEach(lab => {
            if (labs.labs.some(l => l.id === lab.id) && !lab.source.includes("map")) lab.source.push("map");
        });
        this.labs = keep;
        this.addLabs(labs, "map");
        Map.updateLabs();
        this.showLabs();
    }

    static updateLabs = (labs, source) => {
        labs = this.prepare(labs);
        this.checkLabs(labs, source);
        this.removeLabs(labs, source);
        this.addLabs(labs, source);
        Map.updateLabs();
        this.showLabs();
    }

    static clear = () => {
        this.labs = null;
        const labs_holder = document.getElementById("labs-holder");
        if (!labs_holder) return false;
        Array
            .from(labs_holder.childNodes)
            .forEach(x => x.remove())
        ;
        Map.clear();
    }

    static refresh = () => new Promise((resolve, reject) => {
        this.viewToken++;
        this.viewingMapArea = false;
        this.localInflight = null;
        const labs = this.labs && this.labs.filter(lab => lab.source.includes("id"));
        this.clear();
        this.labs = labs;
        Promise
            .all([
                this
                    .getLabs()
                    //.then(() => Labs.showLabs()),
            ].concat(Map.position ? [
                Map
                    .handleEndDrag()
                    //.then(() => Labs.showLabs())
            ] : [])
        )
            .then(() => Labs.showLabs())
            //.then(res => resolve(res))
            .catch(err => reject(err))
    });

    static updateLocalStorage = (id, values = null) => {
        Cache.updateStation(id, values);
    }

    static setBorderColor = (elem, color) => {
        elem.classList.forEach(x => {
            if (x.startsWith("border-")) {
                elem.classList.remove(x);
            }
        })
        elem.classList.add("border-"+color);
    }

    static processDistance = (lab, current_position) => {
        lab.distance_actual = lab.position.distance(current_position);
        lab.distance = Math.max(0,  lab.distance_actual - lab.geofencing_radius);
        lab.distance_formatted = (lab.distance ? "" : "⊙") + Location.formatDistance(lab.distance || lab.distance_actual);
        lab.bearing = current_position.bearing(lab.position);
        lab.bearing_formatted = Location.formatBearing(lab.bearing)
        lab.needle_class = `needle${Math.floor(lab.bearing/5+0.5)*5}`
        return lab
    }
    static processDistances = () => {
        const current_position = new Location(
            localStorage.getItem(config.current_latitude),
            localStorage.getItem(config.current_longitude)
        );
        this.labs.map(lab => this.processDistance(lab, current_position));
    }

    static sortLabs = () => {
        if (null === this.labs) { return }
        this.labs.sort((a, b) =>
            Math.sign(a.distance - b.distance) ||
            a.adventure.localeCompare(b.adventure) ||
            Math.sign(a._nr - b._nr)
        )
        this.labs.forEach((lab, order) => lab.order = order);
    }

    static showLab = (lab, template, holder) => {
        let node;
        node = document.getElementById("id" + lab.id);
        if (!node) {
            node = document.createElement("div");
            node.id = "id" + lab.id;
            node.innerHTML = du.renderTemplate(i18n.translateHtml(template.innerHTML), lab);
        }
        node.dataset.distance = lab.distance;

        this.processDistance(
            lab,
            new Location(
                localStorage.getItem(config.current_latitude),
                localStorage.getItem(config.current_longitude)
            )
        );

        if (!lab.distance_formatted) {
            console.error("Not formatted", lab);
        }

        node.style.order = lab.order;
        Labs.setBorderColor(du.getElementByClassName("lab", node), lab.color);
        du.getElementByClassName("compass", node).classList.value="compass "+ lab.needle_class;
        du.getElementByClassName("distance", node).innerHTML = lab.distance_formatted;
        du.getElementByClassName("bearing", node).innerHTML = lab.bearing_formatted;
        if (!node.getElementsByTagName("input")[0].checked) {
            holder.appendChild(node);
        }
        Helper.markNode(lab.id, node);
        Helper.updateAnswerState(lab.id, node);
        return node
    }

    static showLabs = () => {
        console.log("showLabs");
        if (null === this.labs) { return }
        this.processDistances();
        this.sortLabs()

        const labs_holder = document.getElementById("labs-holder");
        if (!labs_holder) {
            console.error("labs element not found");
            return null;
        }

        if (0 === this.labs.length) {
            const template = document.getElementById("no-labs-template");
            if (!template) {
                console.error("No Labs template not found");
                return null;
            }
            labs_holder.innerHTML = i18n.translateHtml(template.innerHTML);
            return labs_holder;
        }

        const template = document.getElementById("lab_template");
        if (!template) {
            console.error("Lab template not found");
            return null;
        }

        const ids = this.labs.map(lab => "id"+lab.id);
        Array
            .from(labs_holder.children)
            .forEach(
                lab => {
                    if (!ids.includes(lab.getAttribute("id"))) {
                        lab.remove();
                    }
                }
            )
        ;

        this.labs.forEach(lab => {
            this.showLab(lab, template, labs_holder)
        })
        Helper.updateProgressViews();
        document.dispatchEvent(new CustomEvent("alh-labs-shown"));
        return labs_holder;
    }

    // Show saved stations at once, then refresh them from the server.
    static getLabs = () => {
        return this.blockSize().then(async block_size => {
            await Cache.init();
            const query = {
                block_size: block_size,
                filters: localStorage.getItem(config.filters_key),
                latitude: localStorage.getItem(config.current_latitude) || 52.0880131,
                longitude: localStorage.getItem(config.current_longitude) || 5.1273913,
            };

            const running = this.localInflight;
            if (running && running.token === this.viewToken &&
                running.scope === JSON.stringify([query.block_size, query.filters]) &&
                distanceMeters(+running.query.latitude, +running.query.longitude, +query.latitude, +query.longitude) < 500) {
                return running.promise;
            }

            const token = ++this.viewToken;
            this.viewingMapArea = false;
            const cached = Cache.find(query);
            if (cached) {
                Cache.markShown(query);
                this.applyLocal(cached);
                Cache.hint(SAVED_UPDATING);
            }
            const promise = this.getReadData({...query})
                .then(labs => {
                    validate(labs);
                    if (token !== this.viewToken) {
                        Cache.saveArea({...query}, labs, "labs", false);
                        return labs;
                    }
                    Cache.saveArea(query, labs, "labs");
                    this.applyLocal(labs);
                    Cache.hint("");
                    return labs;
                })
                .catch(err => {
                    const saved = Cache.find(query) || cached;
                    if (saved) {
                        if (token === this.viewToken) {
                            if (!cached) this.applyLocal(saved);
                            Cache.hint(SAVED_OFFLINE);
                        }
                        return saved;
                    }
                    throw err;
                })
                .finally(() => {
                    if (this.localInflight && this.localInflight.promise === promise) this.localInflight = null;
                });
            this.localInflight = {promise, token, query, scope: JSON.stringify([query.block_size, query.filters])};
            return promise;
        });
    };

    static applyLocal = (labs) => {
        // A new position should replace the stations of an area chosen earlier on the map.
        if (this.labs) {
            const ids = new Set(labs.labs.map(l => l.id));
            this.labs = this.labs.filter(lab => {
                if (!lab.source) return true;
                lab.source = lab.source.filter(src => src !== "map");
                return lab.source.length || ids.has(lab.id);
            });
        }
        this.updateLabs(labs, "labs");
    };

    static getArea = async (query) => {
        await Cache.init();
        const token = ++this.viewToken;
        this.viewingMapArea = true;
        const cached = Cache.find(query);
        if (cached) {
            Cache.markShown(query);
            this.replaceArea(cached);
            Map.reportArea(cached);
            Cache.hint(SAVED_UPDATING);
        } else {
            Cache.hint("");
        }
        try {
            const labs = validate(await this.getReadData({...query}));
            Cache.saveArea(query, labs, "map", token === this.viewToken);
            if (token !== this.viewToken) return labs;
            this.replaceArea(labs);
            Map.reportArea(labs);
            Cache.hint("");
            return labs;
        } catch (err) {
            if (token !== this.viewToken) return cached || null;
            if (cached) {
                Cache.hint(SAVED_OFFLINE);
                Map.reportArea(cached);
                return cached;
            }
            throw err;
        }
    };

    static restoreStart = async () => {
        await Cache.init();
        const lat = localStorage.getItem(config.current_latitude);
        const lng = localStorage.getItem(config.current_longitude);
        const block_size = await this.blockSize();
        let entry = null;
        if (lat && lng) entry = Cache.findLocal({latitude: lat, longitude: lng, block_size});
        if (!entry) entry = Cache.latest();
        if (!entry) return false;
        this.applyLocal(entry.data);
        Cache.hint(SAVED_UPDATING);
        return true;
    };

    static getReadData = (data) => Labs.getData(data).catch(err => {
        if (navigator.onLine && err instanceof TypeError) {
            return new Promise(r => setTimeout(r, 800)).then(() => Labs.getData(data));
        }
        throw err;
    });

    static combineDetail = (id, detail) => {
        const existing = (this.labs || []).find(lab => id === lab.id);
        const clean = cleanLab(detail);
        if (existing) {
            Object.assign(existing, clean);
            if (!existing.position || typeof existing.position.distance !== "function") {
                const source = existing.source || ["id"];
                Labs.extraLabProperties(existing, source[0] || "id");
                existing.source = source;
            }
            return existing;
        }
        Labs.extraLabProperties(clean, "id");
        if (null === this.labs) this.labs = [clean];
        else this.labs.push(clean);
        return clean;
    };

    static getDetail = (id) => new Promise((resolve, reject) => {
        Cache.init().then(() => {
            const existing = (this.labs || []).find(lab => id === lab.id);
            const saved = Cache.getDetail(id);
            let cached = null;
            if (saved && saved.hasOwnProperty("description")) {
                const detail = {};
                for (const f of DETAIL_FIELDS) if (saved[f] !== undefined) detail[f] = saved[f];
                cached = existing ? this.combineDetail(id, detail) : this.combineDetail(id, saved);
            } else if (existing && existing.hasOwnProperty("description")) {
                cached = existing;
            }
            if (cached) resolve(cached);

            let request = this.detailInflight.get(id);
            if (!request) {
                request = Labs.getData({id: id})
                    .catch(err => {
                        // Retry a temporary network failure once. Only station details are loaded here.
                        if (navigator.onLine && err instanceof TypeError) {
                            return new Promise(r => setTimeout(r, 800)).then(() => Labs.getData({id: id}));
                        }
                        throw err;
                    })
                    .then(lab => {
                        if (!lab || typeof lab !== "object" || !lab.hasOwnProperty("description")) {
                            throw new Error("Invalid station details");
                        }
                        const before = Cache.getDetail(id);
                        const combined = this.combineDetail(id, lab);
                        Cache.saveDetail(combined);
                        const changed = !before || DETAIL_FIELDS.some(f => String(before[f] ?? "") !== String(combined[f] ?? ""));
                        if (cached && changed) {
                            document.dispatchEvent(new CustomEvent("alh-detail-updated", {detail: {id: id}}));
                        }
                        return combined;
                    })
                    .finally(() => this.detailInflight.delete(id));
                this.detailInflight.set(id, request);
            }
            request.then(lab => resolve(lab)).catch(err => {
                const fallback = Cache.getDetail(id);
                if (fallback) return resolve(this.combineDetail(id, fallback));
                if (cached) return resolve(cached);
                reject(err);
            });
        }).catch(reject);
    });

    static showDetail = (lab) => {
        const elem = document.getElementById("id"+ lab.id);
        if (!elem) {
            console.error("Element not found: id"+lab.id);
            return null;
        }
        du.setInnerHtmlByQuery(".description", lab.description.trim().replace("\n", "<br />"), elem);
        du.setInnerHtmlByQuery(".challenge", lab.question, elem);
        du.setInnerHtmlByQuery(".country", lab.country, elem);
        du.setInnerHtmlByQuery(".flag", lab.flag, elem);
        du.setInnerHtmlByQuery(".journal", lab.journal, elem);
        du.setInnerHtmlByQuery(".median-time-to-complete", lab.median_time_to_complete, elem);
        du.setInnerHtmlByQuery(".owner", lab.owner, elem);
        du.setInnerHtmlByQuery(".published-utc", lab.published_utc, elem);
        du.setInnerHtmlByQuery(".ratings-average", lab.ratings_average, elem);
        du.setInnerHtmlByQuery(".ratings-total-count", lab.ratings_total_count, elem);
        du.setInnerHtmlByQuery(".themes", lab.theme_formatted, elem);
        if ("" !== lab.description_video_you_tube_id) {
            du.setInnerHtmlByQuery(
                ".video",
                "<iframe src=\"https://www.youtube-nocookie.com/embed/" +
                lab.description_video_you_tube_id +
                "\"></iframe></div>",
                elem
            );
        }
        if (lab.journal) {
            elem.querySelector(".journal").classList.remove("hidden");
        }

        const select = elem.querySelector(".answer").querySelector("select");
        const input = elem.querySelector(".answer").querySelector("input");

        if (lab.choices) {
            if (elem.dataset.choices !== undefined) {
                select.innerHTML = '<option value="">' + (i18n.translations["labs-select"] || "Wählen:") + '</option>';
            }
            elem.dataset.choices = "1";
            let option;
            if (["blue", "red"].includes(lab.color)) {
                select.innerHTML = '';
                option = document.createElement("option");
                option.textContent = (i18n.translations["labs-other"] || "Other") + ":";
                option.value = '';
                select.appendChild(option);
            }

            select && lab.choices.split("\n").forEach(x => {
                option = document.createElement("option");
                option.textContent = x;
                option.value = x
                    .replace(/\s/g, "")
                    .toLowerCase()
                    .replace("–", "-") // U+2013
                    .replace("—", "-") // U+2014
                    .replace("‘", "'") // U+2018
                    .replace("’", "'") // U+2019
                    //.replace("‛", "'") // U+201B Nope, not the 9 quotation mark
                    .replace("“", '"') // U+201C
                    .replace("”", '"') // U+201D
                    //.replace("„", '"') // U+201E The Yanks probably don't recognise these as double quotes
                ;
                option.selected = option.value === lab.completion_code;
                select.appendChild(option);
            })
            if (!["blue", "red"].includes(lab.color)) {
                input && input.classList.add("hidden");
            }
        } else {
            select && select.classList.add("hidden");
        }
        const savedAnswer = Helper.getStage(lab.id);
        if (input) {
            if (savedAnswer && savedAnswer.hasOwnProperty("answer")) {
                const isChoice = !!lab.choices && lab.choices.split("\n").some(x => Helper.normaliseChoice(x) === savedAnswer.answer);
                input.value = isChoice ? "" : (savedAnswer.answer || "");
            } else {
                input.value = lab.completion_code || "";
            }
        }

        elem.getElementsByClassName("details")[1].classList.remove("blur", "alh-load-hidden", "alh-unloaded", "alh-loading");
        elem.querySelectorAll(".alh-load-error").forEach(e => e.remove());
        Helper.renderChoices(lab, elem);
    }

    static showDetailError = (id) => {
        const node = document.getElementById("id" + id);
        if (!node) return;
        const details = node.querySelector("div.details");
        if (!details || !details.classList.contains("blur") || node.querySelector(".alh-load-error")) return;
        details.classList.add("alh-load-hidden");
        const box = document.createElement("div");
        box.className = "alh-load-error alh-result offline";
        box.setAttribute("role", "status");
        const text = document.createElement("p");
        text.textContent = "Die Station konnte nicht geladen werden. Bitte prüfe deine Internetverbindung und versuche es erneut.";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "alh-btn alh-btn-open";
        button.textContent = "Erneut versuchen";
        button.addEventListener("click", () => {
            box.remove();
            details.classList.remove("alh-load-hidden");
            Labs.getDetail(id)
                .then(lab => Labs.showDetail(lab))
                .catch(() => Labs.showDetailError(id));
        });
        box.append(text, button);
        details.after(box);
    };

    static openLab = (id) => {
        this
            .getDetail(id)
            .then(lab => {
                const _id = lab.id || id
                if (!document.getElementById("id"+_id)) {
                    this.showLab(
                        lab,
                        document.getElementById("lab_template"),
                        document.getElementById("labs-holder")
                    );
                }
                this.showDetail(lab);
                const no_labs = document.getElementById("details-no-labs");
                if (no_labs) {
                    no_labs.nextElementSibling.remove();
                    no_labs.remove();
                }
                du.setChecked("symbol-labs");
                const elem = document.getElementById("details-"+_id);
                if (elem) {
                    elem.parentElement.scrollIntoView(true);
                    du.setChecked(elem);
                    elem.parentElement.scrollIntoView(true);
                    return elem;
                }
            })
            .catch(err => {
                console.warn("Station details could not be loaded", err);
                Labs.showDetailError(id);
            });
    }

    static logLab = (id, code) => new Promise((resolve, reject) => {
        // Never send an answer when the user is not at the station.
        if (!Helper.canCheck(id)) {
            reject(new Error("Far away"));
            return;
        }
        Labs
            .getData({id: id, code: code})
            .then(x => resolve({ ...x, ...{"id": id}}))
            .catch(err => reject(err))
    })
}


Helper.labLookup = id => (Labs.labs || []).find(lab => lab.id === id) || null;

document.addEventListener("alh-detail-updated", e => {
    const id = e.detail && e.detail.id;
    const lab = (Labs.labs || []).find(l => l.id === id);
    const node = document.getElementById("id" + id);
    if (!lab || !node) return;
    const details = node.querySelector("div.details");
    if (!details || details.classList.contains("blur")) return;
    // Do not rebuild the answer field while the user is typing.
    const active = document.activeElement;
    if (active && node.contains(active) && active.matches("input.alh-answer-input")) return;
    Labs.showDetail(lab);
});

document.addEventListener("i18n-translate", () => {
    setTimeout(() => {
        new Set(Array.from(document.querySelectorAll(".answer")).map(b => b.dataset.stage))
            .forEach(id => { if (id) Helper.updateAnswerState(id); });
    }, 0);
});
