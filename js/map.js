import "../vendor/leaflet/leaflet.js"
import config from "./config.js"
import Labs from "./labs.js"
import Location from "./location.js"
import du from "./domutils.js"
import st from "./settings.js"


export default class Map {
    static map = null;
    static tile_name = "";
    static marker = null;
    static active = null;
    static position = null;
    static zoom = null;
    static block_size = null;
    static center_img = null;
    static down_timer = false;
    static down_timeout = 932;
    static drag_timer = false;
    static drag_timeout = 1053;
    static area_sequence = 0;

    //static labs = {}

    static weight = {
        blue: 2,
        orange: 11,
        red: 3,
        yellow: 0,
    }

    // https://leaflet-extras.github.io/leaflet-providers/preview/
    static tiles = Object.entries({
        "OpenStreetMap": [
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
                attribution: "&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors",
                maxZoom: 19,
            }
        ],
        "Esri WorldImagery": [
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
                attribution: "Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community",
            }
        ],
        "OpenTopoMap": [
            "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
                attribution: "Map data: &copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors, <a href=\"http://viewfinderpanoramas.org\">SRTM</a> | Map style: &copy; <a href=\"https://opentopomap.org\">OpenTopoMap</a> (<a href=\"https://creativecommons.org/licenses/by-sa/3.0/\">CC-BY-SA</a>)",
                maxZoom: 17,
            }
        ],
        "Alidade Smooth": [
            "https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.{ext}",
            {
                attribution: "&copy; <a href=\"https://www.stadiamaps.com/\">Stadia Maps</a> &copy; <a href=\"https://openmaptiles.org/\">OpenMapTiles</a> &copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors",
                ext: "png",
                maxZoom: 20,
                minZoom: 0,
            }
        ],
        "Alidade SmoothDark": [
            "https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.{ext}",
            {
                attribution: "&copy; <a href=\"https://www.stadiamaps.com/\">Stadia Maps</a> &copy; <a href=\"https://openmaptiles.org/\">OpenMapTiles</a> &copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors",
                ext: "png",
                maxZoom: 20,
                minZoom: 0,
            }
        ],
        "TopPlusOpen Color": [
            "http://sgx.geodatenzentrum.de/wmts_topplus_open/tile/1.0.0/web/default/WEBMERCATOR/{z}/{y}/{x}.png", {
                attribution: "Map data: &copy; <a href=\"http://www.govdata.de/dl-de/by-2-0\">dl-de/by-2-0</a>",
                maxZoom: 18,
            }
        ],
    }).map(x => [x[0], L.tileLayer(x[1][0], x[1][1])])
        .reduce(function(acc, x) {
            acc[x[0]] = x[1];
            return acc;
        }, {})
    ;



    static init = () => {
        this.map = L.map("leaflet").fitWorld();
        this.marker = L.marker(
            [0, 0],
            {
                icon: L.divIcon({
                    className: "alh-me",
                    html: '<span class="alh-me-dot"></span>',
                    iconSize: [26, 26],
                    iconAnchor: [13, 13],
                }),
                interactive: false,
                keyboard: false,
                zIndexOffset: 1000,
            }
        ).addTo(this.map);
        this.active = L.marker(
            [0.0],
            {
                interactive: false,
                keyboard: false,
                icon: L.icon({
                    iconUrl: "images/svg/marker-orange.svg",
                    shadowUrl: "images/svg/marker-shadow.png",
                    iconSize: [25, 41],
                    shadowSize: [41, 41],
                    iconAnchor: [12, 41],
                    shadowAnchor: [13, 41],
                }),
            }
        );

        Map.setTile();

        L.Control.Center = L.Control.extend({
            onAdd: function(map) {
                this.center_div = L.DomUtil.create("div");
                this.center_div.setAttribute("id", "center_div");
                this.center_div.src = "./images/center.png";

                L.DomEvent.on(this.center_div, "dblclick", (e) => {
                    L.DomEvent.stopPropagation(e);
                });

                L.DomEvent.on(this.center_div, "click", (e) => {
                    Map.centerMap();
                    this.center_div.classList.add("clicked");
                    if (Map.down_timer) {
                        window.clearTimeout(Map.down_timer)
                        this.center_div.classList.remove("clicked");
                        Map.down_timer = false;
                        du.setElementValue(
                            "center_position",
                            !du.getElementValue("center_position")
                        );
                        console.log("center_position", du.getElementValue("center_position"));

                    } else {
                        Map.down_timer = window.setTimeout(
                            () => {
                                this.center_div.classList.remove("clicked");
                                Map.down_timer = false;
                            },
                            Map.down_timeout
                        );
                    }
                    return false;
                });

                return this.center_div;
            },

            onRemove: function(map) {
                // Nothing to do here
            }
        });

        L.control.center = (opts) => new L.Control.Center(opts);
        L.control.center({ position: "topright" }).addTo(this.map);

        L.control.scale().addTo(this.map);
        L.control.layers(Map.tiles, {}, { position: "bottomright"}).addTo(this.map);


        this.map.on("zoomend", e => this.handleEndDrag());
        this.map.on("moveend", e => this.handleEndDrag());
        this.map.on("baselayerchange", e => {
            st.getSetting("tile-name")
                .then(text => {
                    let json = JSON.parse(text);
                    if (!json) { json = {}; }
                    json[du.getColorScheme()] = e.name;
                    st.setItem("tile-name", JSON.stringify(json));
                })
        });
    }

    static setTile = () => {
        if (this.map) {
            st.getSetting("tile-name")
                .then(text => {
                    const old_name = Map.tile_name;
                    const json = JSON.parse(text);
                    document.dispatchEvent(
                        new MessageEvent(
                            "message",
                            {data: "tile: " + text + ", old_name: " + old_name}
                        )
                    );

                    if (json) {
                        Map.tile_name = json[du.getColorScheme()] || Map.tile_name || "OpenStreetMap";
                        if (!Map.tiles[Map.tile_name]) {
                            Map.tile_name = old_name;
                        }
                    }
                    if (old_name !== Map.tile_name) {
                        if (("" !== old_name)) {
                            Map.tiles[old_name].remove();
                        }
                        Map.tiles[Map.tile_name].addTo(this.map);
                    }
                })
            ;
        }
    }
    static clear = () => {
        this.removeLabs()
        this.zoom = 1969;
    }
    static handleEndDrag = () => new Promise((resolve, reject) => {
        if (this.drag_timer) {
            window.clearTimeout(this.drag_timer);
        }
        this.drag_timer = window.setTimeout(
            () => Promise.all([
                st.getSetting("block-size"),
                st.getSetting("hide-logged"),
            ]).then(([block_size, hide_logged,]) => {
                const center = new Location(this.map.getCenter())
                const bounds = this.map.getBounds();
                if (
                    (!this.position) ||
                    (Math.abs(+block_size) * 250 < this.position.distance(center)) ||
                    (this.map.getZoom() < this.zoom) ||
                    (
                        this.map.getZoom() > this.zoom &&
                        document.getElementById("icon-map").classList.contains("alert")
                    )
                ) {
                    this.position = center;
                    this.zoom = this.map.getZoom();
                    const view_km = Math.max(this.map.distance(bounds._southWest, bounds._northEast), 1) / 1000;
                    this.block_size = Math.min(Math.max(view_km, Math.abs(+block_size) || 15), 60);
                    Map.setStatus("Stationen werden geladen …");
                    Labs
                        .getArea({
                            block_size: this.block_size * (hide_logged ? -1 : +1),
                            filters: localStorage.getItem(config.filters_key),
                            latitude: center.latitude,
                            longitude: center.longitude,
                        })
                        .then(res => resolve(res))
                        .catch(err => {
                            // Keep existing stations visible if the map area cannot be loaded.
                            console.warn("Map stations could not be loaded", err);
                            Map.setStatus("Die Stationen konnten nicht geladen werden. Tippe auf „In diesem Gebiet suchen“.", true);
                            this.position = null;
                            resolve(null);
                        })
                }
            }),
            this.drag_timeout
        );
    });

    static id2layer(id) {
        let ret
        this.map.eachLayer(layer => {
            if (
                layer.options.hasOwnProperty("lab_id") &&
                layer.options.lab_id === id
            ) {
                ret = layer;
            }
        })
        return ret
    }

    static setCircleColor = (id, color) => {
        Map.refreshPins();
    }

    static removeLabs = () => {
       const keys = Labs.labs === null ? [] : Map.groupLabs().map(g => g.key);
       this.map.eachLayer(layer => {
            if (
                layer.options.hasOwnProperty("lab_id") &&
                !keys.includes(layer.options.group_key)
            ) {
              this.map.removeLayer(layer);
            }
        })
    }

    static isDone = (id) => {
        try {
            const p = JSON.parse(localStorage.getItem("alh_progress_v1")) || {};
            return !!(p[id] && p[id].status === "correct");
        } catch {
            return false;
        }
    }

    static escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[c]))

    // Stations that lie almost on the same spot share one pin with a number.
    static groupLabs = () => {
        const groups = [];
        (Labs.labs || []).forEach(lab => {
            const lat = +lab.location_latitude;
            const lng = +lab.location_longitude;
            const g = groups.find(g => {
                const dLat = (g.lat - lat) * 111320;
                const dLng = (g.lng - lng) * 111320 * Math.cos(lat * Math.PI / 180);
                return Math.sqrt(dLat * dLat + dLng * dLng) < 12;
            });
            if (g) {
                g.labs.push(lab);
            } else {
                groups.push({lat, lng, labs: [lab]});
            }
        });
        groups.forEach(g => {
            g.labs.sort((a, b) => (a.adventure || "").localeCompare(b.adventure || "") || (+a._nr - +b._nr));
            g.key = g.labs.map(l => l.id).sort().join("_");
        });
        return groups;
    }

    static pinIcon = (group, progress = null) => {
        if (!progress) {
            try { progress = JSON.parse(localStorage.getItem("alh_progress_v1")) || {}; } catch { progress = {}; }
        }
        const note = group.labs.some(l => {
            const p = progress[l.id];
            return !!(p && p.answer && (p.note || !p.status || p.status === "unchecked"));
        });
        const done = group.labs.every(l => Map.isDone(l.id));
        const n = group.labs.length;
        const label = done ? "✓" : (n > 1 ? String(n) : "");
        const names = group.labs.map(l => l.adventure + ": " + l.title).join(", ") + (note ? " (Notiz gespeichert)" : "");
        return L.divIcon({
            className: "alh-pin-wrap",
            html: `<div class="alh-pin ${done ? "done" : "open"}${n > 1 ? " multi" : ""}" role="button" aria-label="${Map.escapeHtml(names)}"><span>${label}</span>${note ? '<i class="alh-pin-note" aria-hidden="true">✎</i>' : ""}</div>`,
            iconSize: [44, 54],
            iconAnchor: [22, 52],
        });
    }

    static addLabs = () => {
        if (!Labs.labs) return;
        let progress = {};
        try { progress = JSON.parse(localStorage.getItem("alh_progress_v1")) || {}; } catch {}
        const groups = Map.groupLabs();
        const keys = groups.map(g => g.key);
        this.map.eachLayer(layer => {
            if (layer.options.hasOwnProperty("lab_id") && !keys.includes(layer.options.group_key)) {
                this.map.removeLayer(layer);
            }
        });
        const existing = {};
        this.map.eachLayer(layer => {
            if (layer.options.hasOwnProperty("lab_id")) existing[layer.options.group_key] = layer;
        });
        groups.forEach(g => {
            const ids = g.labs.map(l => l.id);
            const icon = Map.pinIcon(g, progress);
            if (existing[g.key]) {
                // Keep the same pin element when nothing changed.
                if (existing[g.key].options.alh_icon !== icon.options.html) {
                    existing[g.key].setIcon(icon);
                    existing[g.key].options.alh_icon = icon.options.html;
                }
                existing[g.key].options.lab_ids = ids;
                return;
            }
            const marker = L.marker([g.lat, g.lng], {
                icon: icon,
                alh_icon: icon.options.html,
                lab_id: ids[0],
                lab_ids: ids,
                group_key: g.key,
                keyboard: true,
                riseOnHover: true,
            }).addTo(this.map);
            marker.on("click", () => {
                document.dispatchEvent(new CustomEvent("alh-open-sheet", {detail: {ids: marker.options.lab_ids}}));
            });
        });
    }

    static refreshPins = () => {
        if (!this.map) return;
        this.addLabs();
    }

    static setStatus = (text, warn = false) => {
        const el = document.getElementById("alh-map-status");
        if (!el) return;
        el.textContent = text || "";
        el.classList.toggle("warn", !!warn);
        el.classList.toggle("hidden", !text);
    }

    static reportArea = (labs) => {
        const list = labs && Array.isArray(labs.labs) ? labs.labs : [];
        const advs = new Set(list.map(l => l.adventure_id)).size;
        if (!list.length) {
            Map.setStatus("Hier wurden keine Adventure Labs gefunden. Verschiebe die Karte oder suche einen anderen Ort.", true);
        } else {
            Map.setStatus(list.length + " Stationen in " + advs + " Adventure Labs. Tippe auf einen Pin zum Antworten.");
        }
    }

    // Loads the stations around the current map center (anywhere in the world).
    static searchArea = () => new Promise((resolve) => {
        if (!this.map) return resolve(null);
        const center = this.map.getCenter();
        Promise.all([
            st.getSetting("block-size"),
            st.getSetting("hide-logged"),
        ]).then(([block_size, hide_logged]) => {
            const bounds = this.map.getBounds();
            const view_km = Math.max(this.map.distance(bounds._southWest, bounds._northEast), 1) / 1000;
            const size = Math.min(Math.max(view_km, Math.abs(+block_size) || 15), 60);
            this.position = new Location(center);
            this.zoom = this.map.getZoom();
            this.block_size = size;
            Map.area_loading = true;
            Map.setStatus("Stationen werden geladen …");
            const request = ++Map.area_sequence;
            Labs.getArea({
                block_size: size * (hide_logged ? -1 : +1),
                filters: localStorage.getItem(config.filters_key),
                latitude: center.lat,
                longitude: center.lng,
            }).then(labs => {
                resolve(labs);
            }).catch(err => {
                console.warn("Area search failed", err);
                Map.setStatus("Die Stationen konnten nicht geladen werden. Bitte prüfe das Internet und versuche es erneut.", true);
                resolve(null);
            }).finally(() => {
                if (request === Map.area_sequence) Map.area_loading = false;
            });
        });
    })

    static goTo = (lat, lng, zoom = 14) => {
        this.position = null;
        this.map.setView([lat, lng], zoom);
        return Map.searchArea();
    }

    static updateLabs = () => {
        this.removeLabs();
        this.addLabs();
    }

    static centerMap = () => {
        Labs.blockSize().then(block_size => {
            const delta = Math.abs(block_size) * 90 / 10010 / 4;
            this.position = new Location(
                localStorage.getItem(config.current_latitude),
                localStorage.getItem(config.current_longitude)
            );
            const bounds = [[
                this.position.latitude - delta,
                this.position.longitude - delta / Math.cos(this.position.phi)
            ], [
                this.position.latitude + delta,
                this.position.longitude + delta / Math.cos(this.position.phi)
            ]];
            this.map.fitBounds(bounds);
            if (this.map.getZoom() < 14) this.map.setZoom(14);
            this.zoom = this.map.getZoom()
            this.block_size = block_size
            return bounds;
        });
    }

    static center = () => {
        this.map.invalidateSize();
        if (
            du.getElementValue("symbol-map") &&
            (
                !this.position ||
                du.getElementValue("center_position")
            )
        ) {
            this.centerMap();
        }
    }
}

const colorSchemeObserver = new MutationObserver((mutations, observer) => {
    mutations.forEach(mutation => {
        if (("attributes" === mutation.type) && ("class" === mutation.attributeName)) {
            Map.setTile();
        }
    });
});
colorSchemeObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["class"],
});