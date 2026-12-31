// Bounded offline storage for areas and opened stations. User notes are stored separately.
import config from "./config.js";

const DB_NAME = "alh_lab_cache_v1";
const FALLBACK = "alh_cache_fallback_";
const LAST_KEY = "alh_cache_last_area";
const MAX_AREAS = 30;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_DETAILS = 600;

let db = null;
let ready = null;
const areas = new Map();
const details = new Map();

const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
const bytes = x => JSON.stringify(x).length * 2;
const ls = k => { try { return localStorage.getItem(k); } catch { return null; } };

export function distanceMeters(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const a = Math.sin((lat2 - lat1) * rad / 2) ** 2 +
        Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
    return 6378137 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

const DERIVED = ["position", "source", "theme_formatted", "linear_class", "distance", "distance_actual",
    "distance_formatted", "bearing", "bearing_formatted", "needle_class", "order"];

export function cleanLab(lab) {
    const out = {};
    for (const [k, v] of Object.entries(lab || {})) {
        if (!DERIVED.includes(k) && v !== undefined) out[k] = v;
    }
    return clone(out);
}

function openDb() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("IndexedDB unavailable"));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
            const d = req.result;
            if (!d.objectStoreNames.contains("areas")) d.createObjectStore("areas", {keyPath: "key"});
            if (!d.objectStoreNames.contains("details")) d.createObjectStore("details", {keyPath: "key"});
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error("IndexedDB blocked"));
    });
}

function readAll(store) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, "readonly");
        const req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

// Persist changes; use localStorage only when IndexedDB is not available.
function persist(changes) {
    if (!changes.length) return Promise.resolve();
    const fallback = () => {
        for (const c of changes) {
            try {
                const k = FALLBACK + c.store + "_" + c.key;
                if (c.value) localStorage.setItem(k, JSON.stringify(c.value));
                else localStorage.removeItem(k);
            } catch (err) {
                console.warn("Cache could not be saved", err);
                // Free space, but never remove the user's notes.
                try {
                    const oldest = Array.from(areas.values())
                        .sort((a, b) => a.used - b.used)
                        .find(a => c.store !== "areas" || a.key !== c.key);
                    if (oldest) {
                        dropArea(oldest.key);
                    }
                } catch {}
            }
        }
    };
    if (!db) {
        fallback();
        return Promise.resolve();
    }
    return new Promise(resolve => {
        try {
            const tx = db.transaction(["areas", "details"], "readwrite");
            for (const c of changes) {
                if (c.value) tx.objectStore(c.store).put(c.value);
                else tx.objectStore(c.store).delete(c.key);
            }
            tx.oncomplete = () => resolve();
            tx.onerror = tx.onabort = () => {
                console.warn("Cache storage error", tx.error);
                resolve();
            };
        } catch (err) {
            console.warn("Cache storage error", err);
            resolve();
        }
    });
}

function areaRemovals(key) {
    const changes = [];
    const area = areas.get(key);
    if (!area) return changes;
    areas.delete(key);
    changes.push({store: "areas", key, value: null});
    const remaining = new Set();
    for (const a of areas.values()) for (const l of a.data.labs) remaining.add(String(l.id));
    for (const l of area.data.labs) {
        const id = String(l.id);
        if (!remaining.has(id) && details.has(id)) {
            details.delete(id);
            changes.push({store: "details", key: id, value: null});
        }
    }
    return changes;
}

function dropArea(key) {
    return persist(areaRemovals(key));
}

function prune(protectedArea = null, protectedDetail = null) {
    const changes = [];
    const total = () => {
        let n = 0;
        for (const a of areas.values()) n += a.bytes || 0;
        for (const d of details.values()) n += d.bytes || 0;
        return n;
    };
    while (areas.size > MAX_AREAS || total() > MAX_BYTES) {
        const oldest = Array.from(areas.values())
            .filter(a => a.key !== protectedArea)
            .sort((a, b) => a.used - b.used)[0];
        if (oldest) {
            changes.push(...areaRemovals(oldest.key));
            continue;
        }
        const oldDetail = Array.from(details.values())
            .filter(d => d.key !== protectedDetail)
            .sort((a, b) => a.used - b.used)[0];
        if (oldDetail) {
            details.delete(oldDetail.key);
            changes.push({store: "details", key: oldDetail.key, value: null});
            continue;
        }
        break;
    }
    if (details.size > MAX_DETAILS) {
        const sorted = Array.from(details.values())
            .filter(d => d.key !== protectedDetail)
            .sort((a, b) => a.used - b.used);
        while (details.size > MAX_DETAILS && sorted.length) {
            const d = sorted.shift();
            details.delete(d.key);
            changes.push({store: "details", key: d.key, value: null});
        }
    }
    return changes;
}

function scope() {
    return JSON.stringify([
        ls("setting-data-url") || config.data_url,
        ls(config.filters_key) || "{}",
        ls("setting-language") || "de",
        ls("setting-username") || ""
    ]);
}

function position(query = {}) {
    const lat = parseFloat(query.latitude || ls(config.current_latitude) || 52.0880131);
    const lng = parseFloat(query.longitude || ls(config.current_longitude) || 5.1273913);
    // Leaflet can return longitudes outside -180..180 after wrapping the world.
    const wrapped = Number.isFinite(lng) && (lng < -180 || lng > 180)
        ? (((lng + 180) % 360) + 360) % 360 - 180
        : lng;
    return {lat, lng: wrapped};
}

function findEntry(query = {}) {
    const p = position(query);
    const s = scope();
    const hidden = +query.block_size < 0;
    const size = Math.abs(+query.block_size || 15);
    const tolerance = Math.min(3000, Math.max(1500, size * 150));
    let best = null;
    let bestScore = Infinity;
    for (const a of areas.values()) {
        if (a.scope !== s || !!a.hidden !== hidden) continue;
        const d = distanceMeters(p.lat, p.lng, a.lat, a.lng);
        if (!Number.isFinite(d) || d > tolerance) continue;
        // Prefer a nearby area that covers at least the requested size.
        const score = d + (a.size < size * 0.5 ? 1000 : 0);
        if (score < bestScore) {
            best = a;
            bestScore = score;
        }
    }
    return best;
}

function mergeData(oldData, fresh) {
    const data = {labs: [], max_labs: fresh.max_labs ?? fresh.labs.length};
    if (oldData && Array.isArray(oldData.labs)) {
        const old = new Map(oldData.labs.map(l => [String(l.id), l]));
        data.labs = fresh.labs.map(l => ({...(old.get(String(l.id)) || {}), ...cleanLab(l)}));
    } else {
        data.labs = fresh.labs.map(cleanLab);
    }
    return data;
}

const Cache = {
    init() {
        if (ready) return ready;
        ready = (async () => {
            try {
                await Promise.race([
                    (async () => {
                        const opened = await openDb();
                        db = opened;
                        db.onversionchange = () => { if (db) db.close(); db = null; };
                        const [a, d] = await Promise.all([readAll("areas"), readAll("details")]);
                        for (const x of a) if (!areas.has(x.key)) areas.set(x.key, x);
                        for (const x of d) if (!details.has(x.key)) details.set(x.key, x);
                    })(),
                    new Promise((_, reject) => setTimeout(() => reject(new Error("Cache timeout")), 2500))
                ]);
            } catch (err) {
                console.warn("Using fallback storage for labs", err);
                db = null;
            }
            try {
                for (const k of Object.keys(localStorage)) {
                    if (!k.startsWith(FALLBACK)) continue;
                    const x = JSON.parse(localStorage.getItem(k));
                    if (!x) continue;
                    if (k.startsWith(FALLBACK + "areas_")) {
                        if (!areas.has(x.key) || areas.get(x.key).used < x.used) areas.set(x.key, x);
                    } else if (k.startsWith(FALLBACK + "details_")) {
                        if (!details.has(x.key) || details.get(x.key).used < x.used) details.set(x.key, x);
                    }
                }
            } catch (err) {
                console.warn(err);
            }

            // Move data saved by version 1.0.2 into the new storage.
            const changes = [];
            const removeLegacy = [];
            try {
                for (const k of Object.keys(localStorage)) {
                    if (!k.startsWith("alh_detail_")) continue;
                    const lab = JSON.parse(localStorage.getItem(k));
                    if (lab && lab.id != null) {
                        const id = String(lab.id);
                        if (!details.has(id)) {
                            const clean = cleanLab(lab);
                            const entry = {key: id, lab: clean, used: Date.now(), bytes: bytes(clean)};
                            details.set(id, entry);
                            changes.push({store: "details", key: id, value: entry});
                        }
                        removeLegacy.push(k);
                    }
                }
                const legacy = JSON.parse(ls(config.fetched_labs) || "null");
                if (legacy && Array.isArray(legacy.labs)) {
                    const lat = ls(config.fetched_latitude);
                    const lng = ls(config.fetched_longitude);
                    if (lat && lng && !areas.size) {
                        const data = mergeData(null, legacy);
                        const key = "legacy";
                        const entry = {
                            key, lat: +lat, lng: +lng,
                            size: Math.abs(+ls("setting-block-size") || 15),
                            hidden: false, scope: scope(), kind: "labs",
                            data, used: Date.now(), bytes: bytes(data)
                        };
                        areas.set(key, entry);
                        changes.push({store: "areas", key, value: entry});
                        localStorage.setItem(LAST_KEY, key);
                    }
                    if (db || areas.size) removeLegacy.push(config.fetched_labs);
                }
            } catch (err) {
                console.warn("Old saved labs could not be moved", err);
            }
            changes.push(...prune(ls(LAST_KEY)));
            await persist(changes);
            // Keep legacy data if neither storage could save it.
            let migrated = !!db;
            if (!db) {
                try {
                    migrated = changes.filter(c => c.value).every(c => localStorage.getItem(FALLBACK + c.store + "_" + c.key));
                } catch {}
            }
            if (migrated) {
                for (const k of removeLegacy) {
                    try { localStorage.removeItem(k); } catch {}
                }
            }
        })();
        return ready;
    },

    find(query = {}) {
        const a = findEntry(query);
        return a ? clone(a.data) : null;
    },

    latest() {
        const last = areas.get(ls(LAST_KEY));
        const s = scope();
        if (last && last.scope === s) return clone(last);
        const sorted = Array.from(areas.values()).filter(a => a.scope === s).sort((a, b) => b.used - a.used);
        return sorted.length ? clone(sorted[0]) : null;
    },

    findLocal(query = {}) {
        const a = findEntry(query);
        return a ? clone(a) : null;
    },

    saveArea(query, fresh, kind = "labs", mark = true) {
        if (!fresh || !Array.isArray(fresh.labs)) return Promise.resolve();
        const p = position(query);
        if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return Promise.resolve();
        const existing = findEntry(query);
        const s = scope();
        const hidden = +query.block_size < 0;
        // Replace an area only if its center is nearly the same.
        let key;
        let previous = null;
        if (existing && distanceMeters(p.lat, p.lng, existing.lat, existing.lng) < 1000 &&
            Math.abs(existing.size - Math.abs(+query.block_size || 15)) <= Math.max(5, existing.size * 0.5)) {
            key = existing.key;
            previous = existing.data;
        } else {
            key = p.lat.toFixed(3) + "," + p.lng.toFixed(3) + "," + Math.round(Math.abs(+query.block_size || 15)) +
                "," + (hidden ? "h" : "a") + "," + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        }
        const data = mergeData(previous, fresh);
        const entry = {
            key, lat: p.lat, lng: p.lng,
            size: Math.abs(+query.block_size || 15),
            hidden, scope: s, kind, data,
            used: Date.now(), bytes: bytes(data)
        };
        if (entry.bytes > MAX_BYTES) return Promise.resolve();
        areas.set(key, entry);
        if (mark) {
            try { localStorage.setItem(LAST_KEY, key); } catch {}
        }
        const changes = [{store: "areas", key, value: clone(entry)}];
        changes.push(...prune(key));
        return persist(changes);
    },

    markShown(query) {
        const a = findEntry(query);
        if (!a) return;
        a.used = Date.now();
        try { localStorage.setItem(LAST_KEY, a.key); } catch {}
    },

    getDetail(id) {
        const d = details.get(String(id));
        if (d) return clone(d.lab);
        try {
            const raw = localStorage.getItem("alh_detail_" + id);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },

    saveDetail(lab) {
        if (!lab || lab.id == null) return Promise.resolve();
        const key = String(lab.id);
        const clean = cleanLab(lab);
        const entry = {key, lab: clean, used: Date.now(), bytes: bytes(clean)};
        details.set(key, entry);
        const changes = [{store: "details", key, value: entry}];
        changes.push(...prune(ls(LAST_KEY), key));
        return persist(changes);
    },

    updateStation(id, values) {
        const changes = [];
        for (const a of areas.values()) {
            let changed = false;
            if (values === null) {
                const before = a.data.labs.length;
                a.data.labs = a.data.labs.filter(l => l.id !== id);
                changed = before !== a.data.labs.length;
            } else {
                for (const l of a.data.labs) {
                    if (l.id === id) {
                        Object.assign(l, values);
                        changed = true;
                    }
                }
            }
            if (changed) {
                a.bytes = bytes(a.data);
                changes.push({store: "areas", key: a.key, value: clone(a)});
            }
        }
        const d = details.get(String(id));
        if (d) {
            if (values === null) {
                details.delete(String(id));
                changes.push({store: "details", key: String(id), value: null});
            } else {
                Object.assign(d.lab, values);
                d.bytes = bytes(d.lab);
                changes.push({store: "details", key: d.key, value: clone(d)});
            }
        }
        return persist(changes);
    },

    hint(text) {
        const specs = [
            ["alh-cache-list", () => {
                const labs = document.getElementById("labs");
                if (!labs) return null;
                const summary = document.getElementById("alh-summary");
                return summary ? summary.parentNode : labs;
            }],
            ["alh-cache-map", () => document.getElementById("alh-map-tools")]
        ];
        for (const [id, parentOf] of specs) {
            const parent = parentOf();
            if (!parent) continue;
            let el = document.getElementById(id);
            if (!el) {
                if (!text) continue;
                el = document.createElement("div");
                el.id = id;
                el.className = "alh-cache-hint";
                el.setAttribute("role", "status");
                el.setAttribute("aria-live", "polite");
                if (id === "alh-cache-list") {
                    const summary = document.getElementById("alh-summary");
                    if (summary) summary.before(el);
                    else parent.prepend(el);
                } else {
                    parent.appendChild(el);
                }
            }
            el.textContent = text || "";
            el.classList.toggle("hidden", !text);
        }
    }
};

export default Cache;
