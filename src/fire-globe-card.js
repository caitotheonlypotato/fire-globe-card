import maplibregl from "maplibre-gl";
import maplibreCss from "maplibre-gl/dist/maplibre-gl.css";

const CARD_VERSION = "1.1.3";

// Fixed circle size for incident points (they have no area), in pixels.
const POINT_RADIUS_PX = 7;

// National bushfire boundaries (Geoscience Australia, near real time). Layer 3 is the polygon layer.
const ARCGIS_LAYER_URL =
  "https://services-ap1.arcgis.com/ypkPEy1AmwPKGNNv/ArcGIS/rest/services/Near_Real_Time_Bushfire_Boundaries_view/FeatureServer/3/query";
const PAGE_SIZE = 1000; // the service's maxRecordCount
const MAX_PAGES = 50; // safety stop

// DWD AICON 10 m wind from the DWD GeoServer (Web Coverage Service). Global 0.25° grid, 3-hourly steps.
const WIND_WCS_URL = "https://maps.dwd.de/geoserver/dwd/wcs";
const WIND_COVERAGE = "dwd__Aicon_reg025_fd_sl_UV10M";
const WIND_STEP_MS = 3 * 60 * 60 * 1000;
const WIND_BOUNDS = { south: -44.5, north: -9.5, west: 112, east: 154.5 };
const WIND_SOURCE = "wind-arrows-source";
const WIND_LAYER = "wind-arrows";
const WIND_IMAGE = "wind-arrow";

// Place names for unnamed fires, from OpenStreetMap data via the Overpass API.
// Private.coffee first (no rate limit, asks to be told about large projects), then the main server.
const OVERPASS_ENDPOINTS = [
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];
const PLACE_CACHE_KEY = "fire-globe-card:place-names-v2";
const PLACE_INTERVAL_MS = 1000;
const PLACE_RETRY_PAUSE_MS = 30000;
const OVERPASS_TIMEOUT_MS = 30000;
const ROAD_RADIUS_M = 1000;
const PLACE_RADIUS_M = 5000;
const WIND_LABEL_LAYER = "wind-speed-labels";

const FILL_LAYER = "fires-fill";
const OUTLINE_LAYER = "fires-outline";
const CIRCLE_LAYER = "fires-circles";
const POINT_LAYER = "fires-points";
const LABEL_LAYER = "fires-labels";
const POLY_SOURCE = "fires-polygons";
const CENTRE_SOURCE = "fires-centres";
const CLICKABLE = [CIRCLE_LAYER, POINT_LAYER, FILL_LAYER];
const EMPTY_FC = { type: "FeatureCollection", features: [] };
// Gap kept between an overlay panel and the map attribution text.
const ATTRIBUTION_GAP_PX = 8;
const OVERLAY_WIDTH_PX = 260;
// Size and position of the over-map panel, remembered per browser.
const PANEL_LAYOUT_KEY = "fire-globe-card:overlay-panel";
// Choices made on the map itself (map style, panel location), remembered per browser.
// Each entry keeps the saved-config value it was made on, so an edit in the editor takes over again.
const PREFS_KEY = "fire-globe-card:prefs";
const PREF_KEYS = ["basemap", "details_position"];
// Credits for each source, shown only while that source is on. Wording follows each licence.
const CREDITS = {
  geoscience: "Fire boundaries &copy; Commonwealth of Australia (Geoscience Australia), CC BY 4.0. Scientific product, not for safety-of-life decisions.",
  places: "&copy; OpenStreetMap contributors (ODbL)",
  wind: "Wind &copy; Deutscher Wetterdienst (DWD)",
  qld: "Queensland Bushfire Alert (QFD), CC BY 4.0",
  nsw: "&copy; State of New South Wales (NSW RFS), CC BY 4.0. Current info: www.rfs.nsw.gov.au",
  dataquoll: "Incidents via DataQuoll (dataquoll.io/attribution). Not a substitute for official warnings.",
  vic: "&copy; State of Victoria (Emergency Management Victoria), CC BY 3.0 AU.",
};
const DATAQUOLL_AGENCY = "Aus EmergencyAPI (DataQuoll)";

// Last view of each card on this page, by view_key. Lets the preview keep its zoom and centre
// when the editor rebuilds the card, until the editor or the map changes them.
const LIVE_VIEWS = new Map();

function editorCentre(u) {
  return u.center_lat != null && u.center_lng != null ? [Number(u.center_lng), Number(u.center_lat)] : null;
}

function editorZoom(u) {
  return u.zoom != null ? Number(u.zoom) : null;
}

function sameCentre(a, b) {
  return a === b || (!!a && !!b && a[0] === b[0] && a[1] === b[1]);
}

// Incident type (normalised: lower case, spaces for underscores) -> colour setting. Anything else uses colour_other.
const TYPE_COLOURS = [
  ["bushfire", "colour_bushfire"],
  ["structure fire", "colour_bushfire"],
  ["grass fire", "colour_bushfire"],
  ["vehicle fire", "colour_bushfire"],
  ["other fire", "colour_bushfire"],
  ["fire ban", "colour_bushfire"],
  ["current burnt area", "colour_bushfire"],
  ["prescribed burn", "colour_prescribed_burn"],
  ["burn off", "colour_prescribed_burn"],
  ["flood", "colour_flood"],
  ["storm", "colour_storm"],
  ["cyclone", "colour_storm"],
  ["tree down", "colour_storm"],
  ["earthquake", "colour_earthquake"],
  ["extreme heat", "colour_earthquake"],
  ["rescue", "colour_rescue"],
  ["medical", "colour_rescue"],
  ["vehicle accident", "colour_rescue"],
  ["hazmat", "colour_rescue"],
];
const COLOUR_KEYS = [
  "colour_bushfire",
  "colour_prescribed_burn",
  "colour_flood",
  "colour_storm",
  "colour_earthquake",
  "colour_rescue",
  "colour_other",
  "outline_colour",
  "wind_colour",
  "wind_outline_colour",
  "wind_label_colour",
];

// Fields the service returns as millisecond timestamps.
const DATE_FIELDS = ["ignition_date", "capt_date", "date_retrieved"];
// Fields hidden in the details panel.
const HIDDEN_FIELDS = [
  "OBJECTID",
  "GlobalID",
  "Shape__Area",
  "Shape__Length",
  "label",
  "place_name",
  "name_source",
];

// Shown at the bottom of the details panel: where the fire's name came from.
const NAME_SOURCE_LINES = {
  arcgis: "Name from: ArcGIS (Geoscience Australia)",
  qld_feed: "Name from: nearest locality in the Queensland Bushfire feed",
  osm: "Name from: OpenStreetMap via the Overpass API",
  none: "Name from: no source gave a name",
  qld_point: "Name from: Queensland Bushfire feed",
  nsw_point: "Name from: NSW Rural Fire Service feed",
  emergencyapi_point: "Name from: Aus EmergencyAPI (DataQuoll) event type",
};

const FIELD_NAMES = {
  aus_event_types: "Aus EmergencyAPI incident types (none ticked = all)",
  geo_fire_types: "Geoscience boundary types (none ticked = all)",
  fire_id: "Fire ID",
  fire_name: "Name",
  fire_type: "Type",
  ignition_date: "Ignition",
  capt_date: "Captured",
  capt_method: "Capture method",
  area_ha: "Area (ha)",
  perim_km: "Perimeter (km)",
  state: "State",
  agency: "Agency",
  date_retrieved: "Retrieved",
};

// Rendering fallbacks. The editor shows these for unset settings but only saves changes.
const RENDER_DEFAULTS = {
  basemap: "dark",
  projection: "globe",
  zoom: 1.2,
  center_lat: -25,
  center_lng: 135,
  height: 500,
  details_height: 0, // 0 = no limit: the panel fits its content
  details_position: "below",
  arcgis_url: "",
  refresh_minutes: 10,
  // Circles are visible at or below fade_start_zoom and gone at fade_end_zoom. Shapes do the reverse.
  fade_start_zoom: 4,
  fade_end_zoom: 6,
  fill_opacity: 0.45,
  marker_scale: 0.8,
  marker_min: 3,
  marker_max: 18,
  colour_bushfire: "#e4572e",
  colour_prescribed_burn: "#4daf4a",
  colour_flood: "#1e88e5",
  colour_storm: "#8e24aa",
  colour_earthquake: "#8d6e63",
  colour_rescue: "#d81b60",
  colour_other: "#9e9e9e",
  outline_colour: "#ffffff",
  outline_width: 1.5,
  show_labels: true,
  label_max_length: 14,
  show_hover: true,
  show_details: true,
  show_wind: false,
  wind_spacing_px: 60,
  wind_colour: "#ffffff",
  wind_opacity: 0.9,
  wind_outline_colour: "#000000",
  wind_outline_width: 2,
  show_wind_speed: true,
  wind_label_colour: "#000000",
  lookup_place_names: true,
  wind_size: 0.9,
  wind_refresh_minutes: 20,
};

const BASEMAPS = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/liberty",
  bright: "https://tiles.openfreemap.org/styles/bright",
  positron: "https://tiles.openfreemap.org/styles/positron",
  topo: {
    tiles: ["https://tile.opentopomap.org/{z}/{x}/{y}.png"],
    maxzoom: 17,
    attribution: "&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)",
  },
  shaded: {
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}",
    ],
    maxzoom: 13,
    attribution: "Tiles &copy; Esri",
  },
  satellite: {
    tiles: [
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    ],
    maxzoom: 18,
    attribution: "Tiles &copy; Esri",
  },
};

const BASEMAP_OPTIONS = [
  { value: "dark", label: "Dark streets" },
  { value: "light", label: "Light streets" },
  { value: "bright", label: "Bright streets" },
  { value: "positron", label: "Minimal grey" },
  { value: "topo", label: "Topographic (contours, hill shading)" },
  { value: "shaded", label: "Shaded relief (terrain only)" },
  { value: "satellite", label: "Satellite imagery" },
];

const FIELD_LABELS = {
  arcgis_url: "Data service URL",
  basemap: "Map style",
  projection: "Projection",
  zoom: "Starting zoom",
  center_lat: "Centre latitude",
  center_lng: "Centre longitude",
  height: "Map height (px)",
  details_height: "Details panel maximum height (px)",
  details_position: "Details shown",
  refresh_minutes: "Refresh every (minutes)",
  fade_start_zoom: "Circles fully visible up to zoom",
  fade_end_zoom: "Shapes fully visible from zoom",
  fill_opacity: "Shape fill strength",
  marker_scale: "Circle size scale",
  marker_min: "Smallest circle (px)",
  marker_max: "Largest circle (px)",
  outline_width: "Outline width (px)",
  show_labels: "Show fire name labels",
  label_max_length: "Label length (characters)",
  show_hover: "Hover tooltip",
  show_details: "Update details panel on click",
  show_wind: "Show wind arrows",
  wind_spacing_px: "Wind arrow spacing (pixels)",
  wind_opacity: "Wind arrow opacity",
  wind_outline_width: "Wind arrow outline width (px)",
  show_wind_speed: "Show wind speed in arrows",
  lookup_place_names: "Look up place names for unnamed fires",
  wind_size: "Wind arrow size",
  wind_refresh_minutes: "Wind refresh (minutes)",
};

const FIELD_HELPERS = {
  arcgis_url: "Leave blank to use the national bushfire boundaries layer.",
  projection: "Globe zooms out to a sphere. Flat is a normal map.",
  center_lat: "Leave blank to use the saved view, or the default.",
  refresh_minutes: "How often the fire data is reloaded from the service.",
  fade_start_zoom: "Below this zoom, each fire is shown as a circle sized by its area.",
  fade_end_zoom: "Above this zoom, each fire is shown as its boundary shape.",
  show_details: "When off, clicks don't fill the details panel.",
  details_height: "The panel grows and shrinks to fit its content. 0 = no limit; otherwise the most it will grow to.",
  details_position: "Below map: panel under the map. Over map: a compact panel on the map that you can drag.",
  show_wind: "10 m wind from DWD AICON (global, about 28 km), drawn as arrows. Colour shows speed.",
  wind_spacing_px: "Distance between arrows on screen. Smaller values draw more arrows.",
  wind_refresh_minutes: "AICON updates every 3 hours, so 20 minutes is usually enough.",
  show_wind_speed: "Speed is shown in km/h, rounded to the nearest whole number.",
  lookup_place_names:
    "For fires with no name, uses OpenStreetMap (Overpass API) to show the nearest street, suburb or region. One lookup at a time, cached in this browser for 14 days.",
};

const COLOUR_LABELS = {
  colour_bushfire: "Bushfire",
  colour_prescribed_burn: "Prescribed burn",
  colour_flood: "Flood",
  colour_storm: "Storm / cyclone",
  colour_earthquake: "Earthquake / extreme heat",
  colour_rescue: "Rescue / medical / hazmat",
  colour_other: "Other / unknown type",
  outline_colour: "Outline colour",
  wind_colour: "Wind arrows",
  wind_outline_colour: "Wind arrow outline",
  wind_label_colour: "Wind speed text",
};

// #rrggbb, or #rrggbbaa where the last two digits set opacity (00 = transparent, ff = solid).
const HEX_PATTERN = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

// MapLibre is bundled into this file, so nothing is fetched from a third-party host at runtime.
// Its stylesheet is added inside the card itself: a stylesheet in document.head does not reach
// elements inside Home Assistant's shadow roots.
function addMapLibreStyles(root) {
  if (root.querySelector("style[data-fgc-maplibre]")) return;
  const style = document.createElement("style");
  style.setAttribute("data-fgc-maplibre", "");
  style.textContent = maplibreCss;
  root.prepend(style);
}

function buildStyle(name) {
  const basemap = BASEMAPS[name] || BASEMAPS.dark;
  if (typeof basemap === "string") return basemap;
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      base: {
        type: "raster",
        tiles: basemap.tiles,
        tileSize: 256,
        maxzoom: basemap.maxzoom,
        attribution: basemap.attribution,
      },
    },
    layers: [{ id: "base", type: "raster", source: "base" }],
  };
}

// Mean of the outer ring's vertices. Good enough for placing a marker at national scale.
function centroid(geometry) {
  let ring = null;
  if (geometry.type === "Polygon") ring = geometry.coordinates[0];
  if (geometry.type === "MultiPolygon") ring = geometry.coordinates[0][0];
  if (!ring || !ring.length) return null;
  let x = 0;
  let y = 0;
  for (const [lng, lat] of ring) {
    x += lng;
    y += lat;
  }
  return [x / ring.length, y / ring.length];
}

// Drop placeholder records the service returns when nothing is available.
// A missing fire_id is kept: the boundary is still real, it just has no ID to show.
function isRealFire(p) {
  return !!p && p.fire_id !== "Data not available";
}

// A stable key for a fire: its ID, else its GlobalID, else its OBJECTID.
function fireKey(p) {
  const id = p.fire_id != null && p.fire_id !== "" ? p.fire_id : p.GlobalID || p.OBJECTID;
  return String(id);
}

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// True when the service gave a usable name (not a GUID, not a placeholder).
function hasRealName(p) {
  const name = String(p.fire_name || "").trim();
  return !!name && name !== "Data not available" && !GUID_PATTERN.test(name);
}

// A readable name for a fire: the service's name, then the looked-up place name, then a generic label.
function displayName(p) {
  if (hasRealName(p)) return String(p.fire_name).trim();
  if (p.place_name) return p.place_name;
  const type = (p.fire_type || "fire").toLowerCase();
  return p.state ? `Unnamed ${type} (${p.state})` : `Unnamed ${type}`;
}

// Street and suburb if available, then suburb or town, then local region.
function placeName(address) {
  if (!address) return null;
  const road = address.road || address.pedestrian || address.path;
  const locality =
    address.suburb || address.town || address.city || address.village || address.hamlet || address.locality;
  const region = address.state_district || address.county || address.region;
  if (road && locality) return `${road}, ${locality}`;
  if (locality) return locality;
  if (region) return region;
  return null;
}

// Place names by fire ID, kept in the browser so each fire is only looked up once.
// Each entry holds the name (empty if none was found) and when it was looked up.
const PLACE_CACHE = new Map();
let placeQueue = [];
const placeQueued = new Set();
let placeBusy = false;
const placeListeners = new Set();
const PLACE_CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A cached entry that is still fresh, or null.
function freshPlace(id) {
  const entry = PLACE_CACHE.get(id);
  return entry && Date.now() - entry.t < PLACE_CACHE_MAX_AGE_MS ? entry : null;
}

function loadPlaceCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE_CACHE_KEY)) || {};
    Object.entries(saved).forEach(([id, entry]) => PLACE_CACHE.set(id, entry));
  } catch (err) {
    // Ignore unreadable saved names.
  }
}

function savePlaceCache() {
  try {
    localStorage.setItem(PLACE_CACHE_KEY, JSON.stringify(Object.fromEntries(PLACE_CACHE)));
  } catch (err) {
    // Storage full or blocked; names still work for this page session.
  }
}

function distanceM(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Runs an Overpass query, trying each endpoint in turn. Each attempt times out after
// OVERPASS_TIMEOUT_MS, so a hung server is skipped rather than stalling every later lookup.
// A 429, 406 or 5xx response means pausing for 30 seconds before the next attempt, as the
// Overpass usage guidance asks.
async function overpassQuery(ql) {
  let lastError = null;
  for (const url of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);
    let status = null;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(ql),
        signal: controller.signal,
      });
      status = res.status;
      if (res.ok) {
        const json = await res.json();
        clearTimeout(timer);
        return json;
      }
      lastError = new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      lastError =
        err.name === "AbortError"
          ? new Error(`no response within ${OVERPASS_TIMEOUT_MS / 1000}s from ${url}`)
          : err;
    } finally {
      clearTimeout(timer);
    }
    console.warn("fire-globe-card: Overpass attempt failed:", lastError.message);
    if (status === 429 || status === 406 || (status !== null && status >= 500)) {
      await sleep(PLACE_RETRY_PAUSE_MS);
    }
  }
  throw lastError || new Error("no Overpass endpoint responded");
}

// Named roads within ROAD_RADIUS_M, and named places (suburbs, localities, towns) within PLACE_RADIUS_M.
function nearbyQuery(lat, lng) {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `[out:json][timeout:25];
(
  way(around:${ROAD_RADIUS_M},${at})[highway][name];
  node(around:${PLACE_RADIUS_M},${at})[place~"^(suburb|locality|village|hamlet|town)$"][name];
);
out tags center;`;
}

// The local government area (admin level 6) containing the point.
function regionQuery(lat, lng) {
  const at = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  return `[out:json][timeout:25];
is_in(${at})->.a;
rel(pivot.a)[boundary=administrative][admin_level=6][name];
out tags;`;
}

function nearestNamed(list) {
  return list.reduce((best, item) => (!best || item.d < best.d ? item : best), null);
}

// Picks the nearest road, and the nearest suburb (or else another locality), from the nearby query.
function parseNearby(elements, lat, lng) {
  const roads = [];
  const suburbs = [];
  const localities = [];
  for (const el of elements || []) {
    const tags = el.tags || {};
    if (!tags.name) continue;
    const pt = el.type === "way" ? el.center : el;
    if (!pt || pt.lat == null || pt.lon == null) continue;
    const d = distanceM(lat, lng, pt.lat, pt.lon);
    if (tags.highway) roads.push({ name: tags.name, d });
    else if (tags.place === "suburb") suburbs.push({ name: tags.name, d });
    else if (tags.place) localities.push({ name: tags.name, d });
  }
  const road = nearestNamed(roads);
  const locality = nearestNamed(suburbs) || nearestNamed(localities);
  return { road: road ? road.name : null, locality: locality ? locality.name : null };
}

// Street and suburb if available, then suburb or locality, then the local region.
async function lookupPlace(lat, lng) {
  const nearby = await overpassQuery(nearbyQuery(lat, lng));
  const { road, locality } = parseNearby(nearby.elements, lat, lng);
  if (locality) return road ? `${road}, ${locality}` : locality;

  const region = await overpassQuery(regionQuery(lat, lng));
  const hit = (region.elements || []).find((el) => el.tags && el.tags.name);
  const regionName = hit ? hit.tags.name : null;
  if (road && regionName) return `${road}, ${regionName}`;
  return regionName || road || null;
}

// Queues a lookup. Lookups run one at a time, with a pause between them.
function queuePlaceLookup(id, lat, lng) {
  if (freshPlace(id) || placeQueued.has(id)) return;
  placeQueued.add(id);
  placeQueue.push({ id, lat, lng });
  if (!placeBusy) runPlaceQueue();
}

async function runPlaceQueue() {
  placeBusy = true;
  while (placeQueue.length) {
    const job = placeQueue.shift();
    let found = false;
    try {
      console.info(`fire-globe-card: looking up place for fire ${job.id}`);
      const name = await lookupPlace(job.lat, job.lng);
      console.info(`fire-globe-card: fire ${job.id} -> ${name || "no name found"}`);
      PLACE_CACHE.set(job.id, { name: name || "", t: Date.now() });
      savePlaceCache();
      found = true;
    } catch (err) {
      // Not cached, so a later refresh will try this fire again.
      console.warn("fire-globe-card: place lookup failed", err);
    }
    placeQueued.delete(job.id);
    if (found) placeListeners.forEach((fn) => fn());
    await sleep(PLACE_INTERVAL_MS);
  }
  placeBusy = false;
}

loadPlaceCache();

// ISO timestamp in the form WCS expects, e.g. 2026-11-19T06:00:00Z.
function wcsTime(ms) {
  return new Date(ms).toISOString().split(".")[0] + "Z";
}

// Parses the text/plain grid from a WCS GetCoverage response (two bands: U and V).
// Band row 0 is the northernmost row.
function parseWcsTextGrid(text) {
  const b = text.match(
    /Grid bounds:\s*GeneralBounds\[\(([-\d.eE+]+),\s*([-\d.eE+]+)\),\s*\(([-\d.eE+]+),\s*([-\d.eE+]+)\)\]/
  );
  if (!b) throw new Error("grid bounds missing from response");
  const west = Number(b[1]);
  const south = Number(b[2]);
  const east = Number(b[3]);
  const north = Number(b[4]);

  const e0 = text.match(/PARAMETER\["elt_0_0",\s*([-\d.eE+]+)\]/);
  const e1 = text.match(/PARAMETER\["elt_1_1",\s*([-\d.eE+]+)\]/);
  if (!e0 || !e1) throw new Error("grid spacing missing from response");
  const step0 = Math.abs(Number(e0[1]));
  const step1 = Math.abs(Number(e1[1]));
  if (!(step0 > 0 && step1 > 0)) throw new Error("invalid grid spacing");

  const cols = Math.round((east - west) / step0);
  const rows = Math.round((north - south) / step1);
  if (!(rows > 0 && cols > 0)) throw new Error(`degenerate grid ${rows}x${cols}`);

  return {
    west,
    south,
    step0,
    step1,
    rows,
    cols,
    band0: parseWcsBand(text, "Band 0:", rows, cols),
    band1: parseWcsBand(text, "Band 1:", rows, cols),
  };
}

function parseWcsBand(text, label, rows, cols) {
  const start = text.indexOf(label);
  if (start < 0) throw new Error(`${label} missing from response`);
  let body = text.slice(start + label.length);
  const next = body.search(/\nBand \d+:/);
  if (next >= 0) body = body.slice(0, next);
  const lines = body.split("\n").map((s) => s.trim()).filter(Boolean);
  if (lines.length < rows) throw new Error(`${label} has ${lines.length} rows, expected ${rows}`);
  const out = [];
  for (let r = 0; r < rows; r++) {
    const values = lines[r].split(/\s+/).map(Number);
    if (values.length < cols) throw new Error(`${label} row ${r} is short`);
    out.push(values.slice(0, cols));
  }
  return out;
}

// An upward-pointing arrow with an outline, on a transparent background.
// The outline is drawn as a stroke under the fill, so its visible width is outlineWidth.
function windArrowImage(fillColour, outlineColour, outlineWidth) {
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const g = canvas.getContext("2d");
  const path = () => {
    g.beginPath();
    g.moveTo(24, 8);
    g.lineTo(38, 40);
    g.lineTo(24, 31);
    g.lineTo(10, 40);
    g.closePath();
  };
  path();
  g.lineJoin = "round";
  if (outlineWidth > 0) {
    g.strokeStyle = outlineColour;
    g.lineWidth = outlineWidth * 2; // half of the stroke is covered by the fill
    g.stroke();
  }
  g.fillStyle = fillColour;
  path();
  g.fill();
  return g.getImageData(0, 0, size, size);
}

// Matching against the Queensland Bushfire feed (Home Assistant's qld_bushfire entities).
const FEED_MATCH_M = 1000;
const FEED_CHECK_INTERVAL_MS = 30000;

function titleCase(text) {
  return text.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase());
}

// Localities from the qld_bushfire entities, read from Home Assistant's own state (no outside calls).
// Feed names look like "Information - BIBOOHRA", so the text after the dash is the locality.
function feedPlaces(hass) {
  const out = [];
  const states = hass && hass.states;
  if (!states) return out;
  for (const [id, st] of Object.entries(states)) {
    if (!id.startsWith("geo_location.")) continue;
    const a = st.attributes || {};
    if (a.source !== "qld_bushfire" || a.latitude == null || a.longitude == null) continue;
    const m = String(a.friendly_name || "").match(/^.+?\s+-\s+(.+)$/);
    if (!m) continue;
    out.push({ id, name: titleCase(m[1].trim()), lat: Number(a.latitude), lng: Number(a.longitude) });
  }
  return out;
}

// Incident feeds shown as points. The title rule says how to get the locality from the entity's name.
const POINT_FEEDS = [
  { source: "qld_bushfire", state: "QLD", agency: "Queensland Bushfire feed", title: /^.+?\s+-\s+(.+)$/, switchKey: "show_qld_feed", nameSource: "qld_point" },
  { source: "nsw_rural_fire_service_feed", state: "NSW", agency: "NSW Rural Fire Service feed", title: null, switchKey: "show_nsw_feed", nameSource: "nsw_point" },
  // Aus EmergencyAPI (DataQuoll). State comes from the source_state attribute, and the label from event_type.
  { source: "emergencyapi", stateAttr: "source_state", agency: DATAQUOLL_AGENCY, title: null, labelFromType: true, switchKey: "show_aus_emergencyapi", nameSource: "emergencyapi_point" },
];

// Makes type names comparable: lower case, and spaces, underscores and hyphens count as the same.
// "Large_Bushfire" and "large bushfire" both become "large bushfire".
function normaliseType(t) {
  return String(t || "").toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

// Incident types to keep from Aus EmergencyAPI, normalised. Accepts the editor's list or an older text value.
// Blank keeps all.
function eventTypeFilter(config) {
  const raw = config && config.aus_event_types;
  if (!raw || (Array.isArray(raw) && raw.length === 0)) return null;
  const list = (Array.isArray(raw) ? raw : String(raw).split(","))
    .map(normaliseType)
    .filter(Boolean);
  return list.length ? list : null;
}

// Incident types offered in the editor, from DataQuoll's incidents reference (eventType values).
// "fire" is the category covering every kind of fire, so ticking it matches all of them.
const EVENT_TYPE_OPTIONS = [
  { value: "fire", label: "All fire types" },
  ...[
    "bushfire", "burn_off", "fire_ban", "structure_fire", "vehicle_fire", "grass_fire", "other_fire",
    "hazmat", "rescue", "flood", "storm", "tree_down", "cyclone", "earthquake", "extreme_heat",
    "vehicle_accident", "medical", "alarm", "other",
  ].map((v) => ({ value: v, label: eventLabel(v) })),
];

// Boundary types to keep from Geoscience Australia, from the editor's list. Matching uses the same rules as
// the incident types: case and separators don't matter, and a selected type matches longer names containing it.
// Blank keeps all. Boundaries with no type are shown only when "Unknown" is ticked.
function geoTypeFilter(config, features) {
  const raw = config && config.geo_fire_types;
  if (!raw || (Array.isArray(raw) && raw.length === 0)) return features;
  const terms = (Array.isArray(raw) ? raw : String(raw).split(","))
    .map(normaliseType)
    .filter(Boolean);
  if (!terms.length) return features;
  return features.filter((f) => {
    const t = normaliseType(f.properties && f.properties.fire_type);
    if (t === "") return terms.includes("unknown");
    return terms.some((term) => t.includes(term));
  });
}

// Fire types the Geoscience boundary feed uses, as the feed spells them.
const GEO_TYPE_OPTIONS = [
  { value: "Bushfire", label: "Bushfire" },
  { value: "Prescribed Burn", label: "Prescribed burn" },
  { value: "Current Burnt Area", label: "Current burnt area" },
  { value: "VEGETATION FIRE PARKS", label: "Vegetation fire parks" },
  { value: "Unknown", label: "Unknown (no type recorded)" },
];

// Editor switches for the four sources. A switch that has never been set counts as on.
function sourceOn(config, key) {
  return !config || config[key] !== false;
}

// Keeps the switch states together, so a change in the editor is picked up on the next check.
function switchKey(config) {
  return ["show_qld_feed", "show_nsw_feed", "show_aus_emergencyapi", "show_geoscience"]
    .map((k) => (config && config[k] === false ? "0" : "1"))
    .join("") + "|" + JSON.stringify((config && config.aus_event_types) || "") + "|" + JSON.stringify((config && config.geo_fire_types) || "");
}

// "burn_off" -> "Burn off"
function eventLabel(t) {
  const s = String(t || "").replace(/_/g, " ").trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "Incident";
}

// Incidents from the point feeds, each with the state and agency of its feed.
function pointFeeds(hass) {
  const out = [];
  const states = hass && hass.states;
  if (!states) return out;
  for (const [id, st] of Object.entries(states)) {
    if (!id.startsWith("geo_location.")) continue;
    const a = st.attributes || {};
    const feed = POINT_FEEDS.find((f) => f.source === a.source);
    if (!feed || a.latitude == null || a.longitude == null) continue;
    const raw = String(a.friendly_name || "").trim();
    let name = raw;
    let state = feed.state;
    if (feed.stateAttr) {
      state = String(a[feed.stateAttr] || "").toUpperCase();
      if (!state) continue;
    }
    if (feed.labelFromType) {
      name = `${eventLabel(a.event_type)} (${state})`;
    } else if (feed.title) {
      const m = raw.match(feed.title);
      if (!m) continue;
      name = m[1].trim();
    }
    if (!name) continue;
    out.push({ id, name: feed.labelFromType ? name : titleCase(name), state, agency: feed.agency, lat: Number(a.latitude), lng: Number(a.longitude), switchKey: feed.switchKey, eventType: normaliseType(a.event_type) });
  }
  return out;
}

// Changes whenever the name feed or the point feeds change, so the map rebuilds.
function allFeedKey(hass) {
  return feedKey(feedPlaces(hass)) + "#" + feedKey(pointFeeds(hass));
}

function feedKey(feeds) {
  return feeds.map((f) => `${f.id}=${f.name}@${f.lat},${f.lng}`).join("|");
}

// The name of the nearest feed locality within FEED_MATCH_M of a point, or null.
function nearestFeedName(feeds, lat, lng) {
  let best = null;
  for (const f of feeds) {
    const d = distanceM(lat, lng, f.lat, f.lng);
    if (d <= FEED_MATCH_M && (!best || d < best.d)) best = { name: f.name, d };
  }
  return best ? best.name : null;
}

class FireGlobeCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("fire-globe-card-editor");
  }

  // Sections view: a default grid size for new cards.
  static getGridOptions() {
    return { columns: 12, min_columns: 6, rows: 14, min_rows: 8 };
  }

  static getStubConfig() {
    return {};
  }

  setConfig(config) {
    this._userConfig = config;
    this.style.display = "block";
    this.style.height = "auto";
    this._config = { ...RENDER_DEFAULTS, ...this._applyPrefs(config) };
    if (this._map) {
      this._applyConfigChanges();
      return;
    }
    if (!this._initStarted) this._init();
  }

  constructor() {
    super();
    this._onPlaceUpdate = () => this._buildFireData();
  }

  // Home Assistant sends the state on every change. The feed is only compared every 30 seconds.
  set hass(hass) {
    this._hass = hass;
    this._checkFeed();
  }

  _checkFeed() {
    if (!this._loaded) return;
    const now = Date.now();
    if (now - (this._feedCheckAt || 0) < FEED_CHECK_INTERVAL_MS) return;
    this._feedCheckAt = now;
    if (switchKey(this._config) !== this._switchKey) {
      // A boundary switch needs a fresh fetch (or none); the refresh rebuilds the map too.
      this._switchKey = switchKey(this._config);
      this._refresh();
      return;
    }
    if (allFeedKey(this._hass) !== this._feedKey) this._buildFireData();
  }

  connectedCallback() {
    placeListeners.add(this._onPlaceUpdate);
    // disconnectedCallback stops the map size observer, so start it again when the card is re-attached.
    if (this._mapSizeObserver && this._mapEl) this._mapSizeObserver.observe(this._mapEl);
    if (this._loaded) {
      if (!this._timer) this._startRefresh();
      if (!this._windTimer && this._config.show_wind) this._applyWind();
    }
  }

  disconnectedCallback() {
    this._mapSizeObserver?.disconnect();
    placeListeners.delete(this._onPlaceUpdate);
    clearInterval(this._timer);
    clearInterval(this._windTimer);
    this._timer = null;
    this._windTimer = null;
  }

  getCardSize() {
    return Math.ceil(this._config.height / 50) + 4;
  }

  // Caps the details panel only when a maximum height is set (0 = no limit).
  _maxHeightCss() {
    const h = Number(this._config.details_height) || 0;
    return h > 0 ? `max-height:${h}px;` : "";
  }

  _isOverlay() {
    return this._config.details_position === "overlay";
  }

  // Phones and narrow dashboard columns: the overlay becomes a full-width sheet.
  _isNarrow() {
    return this.clientWidth > 0 && this.clientWidth < 600;
  }

  _syncBasemapSelect() {
    if (this._basemapSelect) this._basemapSelect.value = this._config.basemap || RENDER_DEFAULTS.basemap;
  }

  // The map's own style dropdown: applies at once and saves the choice to the card's config.
  _loadPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  _savePrefs(prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (e) {
      // Storage unavailable: the choice still applies for this session.
    }
  }

  // Applies the remembered map choices over the saved config. A choice stops applying once the
  // saved value has changed (for example, when it is edited in the editor).
  _applyPrefs(config) {
    const prefs = this._loadPrefs();
    const out = { ...config };
    let changed = false;
    for (const key of PREF_KEYS) {
      const pref = prefs[key];
      if (!pref) continue;
      if (String(config[key] ?? null) === String(pref.base ?? null)) {
        out[key] = pref.value;
      } else {
        delete prefs[key];
        changed = true;
      }
    }
    if (changed) this._savePrefs(prefs);
    return out;
  }

  // Changes a setting from the map: applies it now, remembers it in this browser, and saves it to the card.
  _setMapPref(key, value) {
    const base = (this._userConfig || {})[key] ?? null;
    const prefs = this._loadPrefs();
    prefs[key] = { value, base };
    this._savePrefs(prefs);
    this._config = { ...this._config, [key]: value };
    this._userConfig = { ...(this._userConfig || {}), [key]: value };
    this._applyConfigChanges();
    this._syncMapControls();
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        bubbles: true,
        composed: true,
        detail: { config: this._userConfig },
      })
    );
  }

  _setBasemap(name) {
    this._setMapPref("basemap", name);
  }

  _setPanelOnMap(onMap) {
    this._setMapPref("details_position", onMap ? "overlay" : "below");
  }

  _syncMapControls() {
    this._syncBasemapSelect();
    if (this._panelToggle) this._panelToggle.checked = this._isOverlay();
  }

  // Moves the details panel between below the map and on top of it, and styles it for that place.
  _applyDetailsMode() {
    const d = this._detailsEl;
    const map = this.querySelector(".fgc-map");
    const wrap = this.querySelector(".fgc-wrap");
    if (!d || !map || !wrap) return;
    if (this._isOverlay()) {
      if (d.parentElement !== map) map.appendChild(d);
      const narrow = this._isNarrow();
      d.style.cssText = `position:absolute;width:${narrow ? "calc(100% - 16px)" : `${OVERLAY_WIDTH_PX}px`};max-width:${narrow ? "none" : "45%"};max-height:${narrow ? "35%" : "45%"};
        box-sizing:border-box;padding:6px 8px;border-radius:8px;z-index:4;resize:both;
        background:rgba(0,0,0,.72);color:#fff;font-size:12px;line-height:1.4;overflow:auto;`;
      // Hidden until a fire is selected, unless there is a status message to show.
      d.style.display = this._selected || this._status || this._windStatus ? "" : "none";
      const saved = this._loadPanelLayout();
      if (!narrow && saved.width > 0 && saved.height > 0) {
        d.style.width = `${saved.width}px`;
        d.style.height = `${saved.height}px`;
        d.style.maxWidth = "100%";
        d.style.maxHeight = "95%";
      }
      if (!narrow && !this._overlayPos && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        this._overlayPos = { left: saved.left, top: saved.top };
      }
      this._placeOverlay();
    } else {
      if (d.parentElement !== wrap) wrap.appendChild(d);
      d.style.cssText = `margin-top:8px;${this._maxHeightCss()}padding:10px 12px;box-sizing:border-box;
        border-radius:12px;background:var(--ha-card-background,#1e1e1e);
        color:var(--primary-text-color,#eee);font-size:13px;line-height:1.5;overflow-y:auto;`;
    }
  }

  // Credits sit in the card below the map, so an overlay only needs a small gap from the map's bottom edge.
  _attributionClearance() {
    return ATTRIBUTION_GAP_PX;
  }

  // Basemap and data credits, shown as plain text under the map.
  _renderCredits() {
    if (!this._creditsEl) return;
    const basemap = BASEMAPS[this._config.basemap] || BASEMAPS.dark;
    const base =
      typeof basemap === "string"
        ? "&copy; OpenFreeMap &copy; OpenMapTiles &copy; OpenStreetMap contributors"
        : basemap.attribution;
    const c = this._config;
    const on = (k) => c[k] !== false;
    const parts = [base];
    if (on("show_geoscience")) parts.push(CREDITS.geoscience);
    if (c.lookup_place_names !== false && (this._centreData?.features || []).some((f) => f.properties.name_source === "osm")) {
      parts.push(CREDITS.places);
    }
    if (on("show_qld_feed") && this._hasPoints("QLD", null)) parts.push(CREDITS.qld);
    if (on("show_nsw_feed") && this._hasPoints("NSW", null)) parts.push(CREDITS.nsw);
    if (on("show_aus_emergencyapi") && this._hasPoints(null, DATAQUOLL_AGENCY)) {
      parts.push(CREDITS.dataquoll);
      if (this._hasPoints("VIC", DATAQUOLL_AGENCY)) parts.push(CREDITS.vic);
    }
    if (c.show_wind) parts.push(CREDITS.wind);
    this._creditsEl.innerHTML = parts.join(" &middot; ");
  }

  // True when the map has point incidents for a state, or from an agency, so only those credits show.
  _hasPoints(state, agency) {
    return (this._centreData?.features || []).some(
      (f) =>
        f.properties.is_point &&
        (state === null || f.properties.state === state) &&
        (agency === null || f.properties.agency === agency)
    );
  }

  // Positions the overlay: bottom-right by default, or where the user dragged it, kept inside the map.
  // commit = true stores the clamped position as the panel's position (used while dragging).
  // Otherwise the saved position is kept as it is, and only the displayed position is kept on the map.
  _placeOverlay(commit = false) {
    const d = this._detailsEl;
    const map = d && d.parentElement;
    if (!d || !map || !this._isOverlay()) return;
    const clearance = this._attributionClearance();
    if (!this._overlayPos) {
      d.style.left = "auto";
      d.style.top = "auto";
      d.style.right = "8px";
      d.style.bottom = `${clearance}px`;
      return;
    }
    let { left, top } = this._overlayPos;
    // Before the card is laid out the map has no size, so don't clamp against zero.
    if (map.clientWidth > 0 && map.clientHeight > 0) {
      const maxLeft = Math.max(0, map.clientWidth - d.offsetWidth);
      const maxTop = Math.max(0, map.clientHeight - d.offsetHeight - clearance);
      left = Math.min(maxLeft, Math.max(0, left));
      top = Math.min(maxTop, Math.max(0, top));
      if (commit) this._overlayPos = { left, top };
    }
    d.style.left = `${left}px`;
    d.style.top = `${top}px`;
    d.style.right = "auto";
    d.style.bottom = "auto";
  }

  _loadPanelLayout() {
    try {
      return JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  _savePanelLayout(patch) {
    try {
      localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify({ ...this._loadPanelLayout(), ...patch }));
    } catch (e) {
      // Storage can be unavailable (private browsing); the panel still works, it just won't be remembered.
    }
  }

  // Called whenever the panel changes size, including when its content changes.
  _onPanelResize() {
    const d = this._detailsEl;
    if (!d || !this._isOverlay() || d.style.display === "none") return;
    if (this._resizing) this._savePanelLayout({ width: d.offsetWidth, height: d.offsetHeight });
    this._placeOverlay();
  }

  // Shows the panel. In overlay mode it is shown only when there is something to display.
  _setPanelVisible(visible) {
    if (!this._detailsEl) return;
    this._detailsEl.style.display = !this._isOverlay() || visible ? "" : "none";
  }

  // Drag the overlay by its header. Clicks on the close button don't start a drag.
  _startDrag(e) {
    const d = this._detailsEl;
    const map = d.parentElement;
    const start = d.getBoundingClientRect();
    const offX = e.clientX - start.left;
    const offY = e.clientY - start.top;
    e.preventDefault();
    const onMove = (ev) => {
      const box = map.getBoundingClientRect();
      this._overlayPos = { left: ev.clientX - box.left - offX, top: ev.clientY - box.top - offY };
      this._placeOverlay(true);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (this._overlayPos) this._savePanelLayout(this._overlayPos);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async _init() {
    this._initStarted = true;
    this.innerHTML = `
      <div class="fgc-wrap" style="position:relative;width:100%;">
        <div class="fgc-map" style="height:${this._config.height}px;width:100%;
             position:relative;border-radius:var(--ha-card-border-radius,12px);overflow:hidden;"></div>
        <div class="fgc-credits" style="font-size:10px;line-height:1.4;opacity:.75;
             padding:4px 2px 0;color:var(--secondary-text-color,#aaa);"></div>
        <button class="fgc-save" title="Save the current view as the default"
             style="position:absolute;top:8px;left:8px;z-index:6;padding:4px 10px;
             border:none;border-radius:6px;background:rgba(20,20,20,.85);color:#eee;
             font-size:12px;cursor:pointer;">Set as default view</button>
        <div class="fgc-tr" style="position:absolute;top:8px;right:8px;z-index:6;display:flex;flex-direction:column;align-items:flex-end;gap:6px;">
        <select class="fgc-basemap" title="Map style"
             style="max-width:55%;padding:4px 8px;
             border:none;border-radius:6px;background:rgba(20,20,20,.85);color:#eee;font-size:12px;
             cursor:pointer;">
          ${BASEMAP_OPTIONS.map((o) => `<option value="${o.value}">${o.label}</option>`).join("")}
        </select>
        <label class="fgc-panel-toggle" title="Show the details panel on the map"
             style="display:flex;align-items:center;gap:4px;
             padding:3px 8px;border-radius:6px;background:rgba(20,20,20,.85);color:#eee;font-size:12px;
             cursor:pointer;">
          <input type="checkbox" style="margin:0;cursor:pointer;"> Panel on map
        </label>
        </div>
        <button class="fgc-reset" title="Reset to the card's default view"
             style="position:absolute;top:40px;left:8px;z-index:6;padding:4px 10px;
             border:none;border-radius:6px;background:rgba(20,20,20,.85);color:#eee;
             font-size:12px;cursor:pointer;">⟲ Reset view</button>
        <div class="fgc-hover" style="display:none;position:absolute;z-index:5;
             pointer-events:none;max-width:260px;padding:8px 10px;border-radius:8px;
             background:rgba(20,20,20,.92);color:#eee;font-size:13px;line-height:1.4;
             box-shadow:0 2px 10px rgba(0,0,0,.5);"></div>
        <div class="fgc-details" style="margin-top:8px;${this._maxHeightCss()}
             padding:10px 12px;box-sizing:border-box;border-radius:12px;
             background:var(--ha-card-background,#1e1e1e);
             color:var(--primary-text-color,#eee);font-size:13px;line-height:1.5;
             overflow-y:auto;"></div>
      </div>`;

    this._hoverEl = this.querySelector(".fgc-hover");
    this._detailsEl = this.querySelector(".fgc-details");
    this._creditsEl = this.querySelector(".fgc-credits");
    this._basemapSelect = this.querySelector(".fgc-basemap");
    this._basemapSelect.onchange = () => this._setBasemap(this._basemapSelect.value);
    this._panelToggle = this.querySelector(".fgc-panel-toggle input");
    this._panelToggle.onchange = () => this._setPanelOnMap(this._panelToggle.checked);
    this._syncMapControls();
    this._renderCredits();
    this._detailsEl.addEventListener("pointerdown", (e) => {
      if (!this._isOverlay() || e.button > 0) return;
      const r = this._detailsEl.getBoundingClientRect();
      if (e.clientX > r.right - 18 && e.clientY > r.bottom - 18) {
        // Bottom-right corner: the browser's resize grip. Lift the default height cap so the panel can grow.
        this._resizing = true;
        this._detailsEl.style.maxHeight = "95%";
        this._detailsEl.style.maxWidth = "100%";
        window.addEventListener(
          "pointerup",
          () => {
            this._resizing = false;
            this._savePanelLayout({ width: this._detailsEl.offsetWidth, height: this._detailsEl.offsetHeight });
          },
          { once: true }
        );
        return;
      }
      if (e.target.closest(".fgc-close") || !e.target.closest("[data-drag]")) return;
      this._startDrag(e);
    });
    this._resizeObserver = new ResizeObserver(() => this._onPanelResize());
    this._resizeObserver.observe(this._detailsEl);
    this._applyDetailsMode();
    this._showPlaceholder();
    this._applyConfigChanges(true);

    addMapLibreStyles(this);

    const view = this._startView();
    const mapEl = this.querySelector(".fgc-map");
    this._mapEl = mapEl;
    this._map = new maplibregl.Map({
      container: mapEl,
      style: buildStyle(this._config.basemap),
      center: view.center,
      zoom: view.zoom,
      projection: { type: this._config.projection },
      attributionControl: false,
    });
    // The map can be created before the dashboard has finished laying out the card, so its canvas
    // keeps the wrong size. Re-measure whenever the container changes size, and once after the first frame.
    this._mapSizeObserver?.disconnect();
    this._mapSizeObserver = new ResizeObserver(() => this._map?.resize());
    this._mapSizeObserver.observe(mapEl);
    requestAnimationFrame(() => this._map?.resize());

    this._map.on("error", (e) => console.error("fire-globe-card map error:", e));
    this.querySelector(".fgc-save").onclick = () => this._saveView();
    this.querySelector(".fgc-reset").onclick = () => this._resetView();
    this._map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-left"
    );


    this._map.on("load", () => {
      this._applyProjection();
      this._addSources();
      this._addLayers();
      this._applyPaint();

      this._map.on("mousemove", (e) => this._handleHover(e));
      this._map.on("mouseout", () => this._hideHover());
      this._map.on("click", (e) => this._handleClick(e));
      this._map.on("movestart", () => this._hideHover());
      this._map.on("moveend", () => {
        this._recordView();
        this._rebuildWindArrows();
      });

      this._appliedBasemap = this._config.basemap;
      this._loaded = true;
      this._startRefresh();
      this._applyWind();
    });
  }

  // ----- Fire data --------------------------------------------------------

  _startRefresh() {
    clearInterval(this._timer);
    const c = this._config;
    this._appliedFeedKey = [c.arcgis_url, c.refresh_minutes].join("|");
    this._refresh();
    const minutes = Math.max(1, Number(c.refresh_minutes) || 10);
    this._timer = setInterval(() => this._refresh(), minutes * 60 * 1000);
  }

  async _refresh() {
    try {
      // Boundaries come from Geoscience Australia. If that switch is off, nothing is fetched.
      const features = sourceOn(this._config, "show_geoscience") ? await this._fetchFires() : [];
      this._setFires(geoTypeFilter(this._config, features));
      this._lastUpdated = new Date();
      this._status = null;
    } catch (err) {
      console.error("fire-globe-card: could not load fire data", err);
      this._status = `Could not load fire data (${err.message}). Showing the last update.`;
    }
    if (!this._selected) this._showPlaceholder();
  }

  // Pages through the layer, since the service returns at most PAGE_SIZE features per request.
  async _fetchFires() {
    const base = this._config.arcgis_url || ARCGIS_LAYER_URL;
    const all = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const params = new URLSearchParams({
        where: "1=1",
        outFields: "*",
        returnGeometry: "true",
        orderByFields: "OBJECTID",
        resultOffset: String(page * PAGE_SIZE),
        resultRecordCount: String(PAGE_SIZE),
        f: "geojson",
      });
      const res = await fetch(`${base}?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.error) throw new Error(json.error.message || "ArcGIS error");
      const features = json.features || [];
      all.push(...features);
      if (features.length < PAGE_SIZE) break;
    }
    return all;
  }

  // Keeps the fetched features, then builds the map data from them.
  _setFires(features) {
    this._rawFires = features;
    this._buildFireData();
  }

  // Splits the features into boundary shapes and centre points for the circles and labels.
  // Fires without a real name get a looked-up place name where one is cached.
  _buildFireData() {
    const lookup = this._config.lookup_place_names !== false;
    const feeds = feedPlaces(this._hass);
    this._feedKey = allFeedKey(this._hass);
    const shapes = [];
    const centres = [];
    for (const f of this._rawFires || []) {
      const p = f.properties || {};
      if (!isRealFire(p) || !f.geometry) continue;
      const id = fireKey(p);
      const named = hasRealName(p);
      const c = centroid(f.geometry);
      // Feed match first (no outside call), then a cached OpenStreetMap name.
      const feedName = !named && c ? nearestFeedName(feeds, c[1], c[0]) : null;
      const cachedName = !named && !feedName ? (freshPlace(id) || {}).name || "" : "";
      // Which source the name came from: the service, the Queensland feed, or the OpenStreetMap cache.
      const nameSource = named ? "arcgis" : feedName ? "qld_feed" : cachedName ? "osm" : "none";
      const props = { ...p, place_name: named ? "" : feedName || cachedName, name_source: nameSource };
      props.label = this._shortLabel(displayName(props));
      shapes.push({ type: "Feature", geometry: f.geometry, properties: props });
      if (c) {
        centres.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: c },
          properties: props,
        });
        if (lookup && !named && !feedName) queuePlaceLookup(id, c[1], c[0]);
      }
    }
    // Queensland and NSW incidents from the point feeds. These are points, not boundaries.
    // Skipped where a national boundary for the same state already sits within 2 km, so a fire isn't drawn twice.
    for (const feed of pointFeeds(this._hass)) {
      if (!sourceOn(this._config, feed.switchKey)) continue;
      if (feed.switchKey === "show_aus_emergencyapi") {
        const types = eventTypeFilter(this._config);
        // A selected type matches any incident whose type contains it, so "bushfire" also matches "large bushfire".
        if (types && !types.some((t) => feed.eventType.includes(t))) continue;
      }
      const covered = centres.some(
        (c) =>
          c.properties.state === feed.state &&
          distanceM(feed.lat, feed.lng, c.geometry.coordinates[1], c.geometry.coordinates[0]) < 2000
      );
      if (covered) continue;
      const props = {
        fire_id: "",
        fire_name: "",
        fire_type: `${feed.state} incident`,
        colour_type: feed.eventType || undefined,
        state: feed.state,
        agency: feed.agency,
        place_name: feed.name,
        name_source: feed.nameSource,
        is_point: true,
      };
      // Incident points show their full name. The map wraps long names onto more lines rather than cutting them off.
      props.label = String(feed.name);
      centres.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [feed.lng, feed.lat] },
        properties: props,
      });
    }
    this._count = shapes.length;
    this._polyData = { type: "FeatureCollection", features: shapes };
    this._centreData = { type: "FeatureCollection", features: centres };
    this._renderCredits();
    this._update();
  }

  // ----- Wind data --------------------------------------------------------

  _applyWind() {
    if (!this._loaded) return;
    clearInterval(this._windTimer);
    this._windTimer = null;
    const c = this._config;
    const on = !!c.show_wind;
    this._appliedWindKey = [on, c.wind_refresh_minutes].join("|");
    this._applyWindVisibility();
    if (!on) {
      this._windData = EMPTY_FC;
      this._windStatus = null;
      this._update();
      if (!this._selected) this._showPlaceholder();
      return;
    }
    this._refreshWind();
    const minutes = Math.max(5, Number(c.wind_refresh_minutes) || 20);
    this._windTimer = setInterval(() => this._refreshWind(), minutes * 60 * 1000);
  }

  async _refreshWind() {
    const gen = (this._windGen = (this._windGen || 0) + 1);
    try {
      const grid = await this._fetchWindGrid();
      if (gen !== this._windGen) return;
      this._windGrid = grid;
      this._windStatus = null;
      this._rebuildWindArrows();
    } catch (err) {
      if (gen !== this._windGen) return;
      console.warn("fire-globe-card: wind data failed", err);
      this._windStatus = `Wind unavailable: ${err.message}`;
    }
    this._update();
    if (!this._selected) this._showPlaceholder();
  }

  // Lists the model run times the coverage offers.
  async _windRunTimes() {
    const params = new URLSearchParams({
      service: "WCS",
      version: "2.0.1",
      request: "DescribeCoverage",
      coverageId: WIND_COVERAGE,
    });
    const res = await fetch(`${WIND_WCS_URL}?${params}`);
    if (!res.ok) throw new Error(`DescribeCoverage HTTP ${res.status}`);
    const xml = await res.text();
    const start = xml.indexOf('name="REFERENCE_TIME"');
    if (start < 0) throw new Error("no model run list in coverage description");
    const end = xml.indexOf("</wcsgs:DimensionDomain>", start);
    const slice = xml.slice(start, end < 0 ? undefined : end);
    return [...slice.matchAll(/<gml:timePosition>([^<]+)<\/gml:timePosition>/g)]
      .map((m) => Date.parse(m[1]))
      .filter(Number.isFinite);
  }

  // Picks the latest 3-hour step, then the latest model run that is at least one step old.
  async _fetchWindGrid() {
    const runs = await this._windRunTimes();
    const valid = Math.floor(Date.now() / WIND_STEP_MS) * WIND_STEP_MS;
    const run = runs.filter((t) => t + WIND_STEP_MS <= valid).sort((a, b) => a - b).pop();
    if (run == null) throw new Error("no model run available yet");

    const params = new URLSearchParams({
      service: "WCS",
      version: "2.0.1",
      request: "GetCoverage",
      coverageId: WIND_COVERAGE,
      format: "text/plain",
    });
    params.append("subset", `Lat(${WIND_BOUNDS.south},${WIND_BOUNDS.north})`);
    params.append("subset", `Long(${WIND_BOUNDS.west},${WIND_BOUNDS.east})`);
    params.append("subset", `time("${wcsTime(valid)}")`);
    params.append("subset", `REFERENCE_TIME("${wcsTime(run)}")`);

    const res = await fetch(`${WIND_WCS_URL}?${params}`);
    if (!res.ok) throw new Error(`GetCoverage HTTP ${res.status}`);
    const text = await res.text();
    if (text.startsWith("<?xml") || text.includes("ExceptionReport")) {
      const m = text.match(/<ows:ExceptionText>([\s\S]+?)<\/ows:ExceptionText>/);
      throw new Error(m ? m[1].trim() : "WCS exception");
    }
    return parseWcsTextGrid(text);
  }

  // Recomputes the arrows from the last wind grid, so spacing follows the current zoom.
  _rebuildWindArrows() {
    if (!this._map || !this._config.show_wind || !this._windGrid) {
      this._windData = EMPTY_FC;
    } else {
      this._windData = this._windFeatures(this._windGrid);
    }
    this._update();
  }

  // Places arrows on a regular grid of screen pixels, converts each point to lon/lat, and samples the wind there.
  _windFeatures(g) {
    const map = this._map;
    const spacing = Math.min(120, Math.max(40, Number(this._config.wind_spacing_px) || 60));
    const width = map.getContainer().clientWidth;
    const height = map.getContainer().clientHeight;

    const sample = (lat, lon) => {
      const r = Math.round((lat - g.south) / g.step1 - 0.5);
      const c = Math.round((lon - g.west) / g.step0 - 0.5);
      if (r < 0 || r >= g.rows || c < 0 || c >= g.cols) return null;
      const row = g.rows - 1 - r; // band row 0 is north
      const u = g.band0[row][c];
      const v = g.band1[row][c];
      if (!Number.isFinite(u) || !Number.isFinite(v) || Math.abs(u) >= 200 || Math.abs(v) >= 200) return null;
      return { u, v };
    };

    const features = [];
    for (let y = spacing / 2; y < height; y += spacing) {
      for (let x = spacing / 2; x < width; x += spacing) {
        const ll = map.unproject([x, y]);
        if (!ll || !Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) continue;
        if (
          ll.lat < WIND_BOUNDS.south || ll.lat > WIND_BOUNDS.north ||
          ll.lng < WIND_BOUNDS.west || ll.lng > WIND_BOUNDS.east
        ) continue;
        const w = sample(ll.lat, ll.lng);
        if (!w) continue;
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: [ll.lng, ll.lat] },
          properties: {
            // Direction the wind blows toward, clockwise from north (the arrow points that way).
            rotation: (Math.atan2(w.u, w.v) * 180) / Math.PI,
            speed: Math.hypot(w.u, w.v),
          },
        });
      }
    }
    return { type: "FeatureCollection", features };
  }

  // ----- Map helpers ------------------------------------------------------

  _colour(key) {
    const value = this._config[key];
    return HEX_PATTERN.test(value || "") ? value : RENDER_DEFAULTS[key];
  }

  _zoomStops() {
    const start = Number(this._config.fade_start_zoom);
    const end = Math.max(Number(this._config.fade_end_zoom), start + 0.5);
    return [start, end];
  }

  // Colour by incident type, falling back to the "other" colour. Points carry their real type in colour_type;
  // boundaries use their fire_type.
  _typeColourExpr() {
    const expr = ["match", ["downcase", ["to-string", ["coalesce", ["get", "colour_type"], ["get", "fire_type"]]]]];
    for (const [type, key] of TYPE_COLOURS) expr.push(type, this._colour(key));
    expr.push(this._colour("colour_other"));
    return expr;
  }

  // Circle radius from the square root of area, clamped to the min and max settings.
  _circleRadiusExpr() {
    const c = this._config;
    const min = Number(c.marker_min);
    const max = Math.max(Number(c.marker_max), min);
    const scale = Number(c.marker_scale);
    // Points have no area, so they would sit at the minimum size, where the outline hides the fill.
    // Give them a fixed size large enough for the fill to show.
    const areaRadius = ["max", min, ["min", max, ["*", scale, ["sqrt", ["max", 0, ["coalesce", ["get", "area_ha"], 0]]]]]];
    return ["case", ["==", ["get", "is_point"], true], Math.max(min, POINT_RADIUS_PX), areaRadius];
  }

  _shapeOpacityExpr() {
    const [start, end] = this._zoomStops();
    return ["interpolate", ["linear"], ["zoom"], start, 0.08, end, Number(this._config.fill_opacity)];
  }

  _circleOpacityExpr() {
    const [start, end] = this._zoomStops();
    return ["interpolate", ["linear"], ["zoom"], start, 0.9, end, 0];
  }

  _addSources() {
    if (!this._map.getSource(POLY_SOURCE)) {
      this._map.addSource(POLY_SOURCE, { type: "geojson", data: this._polyData || EMPTY_FC });
    }
    if (!this._map.getSource(CENTRE_SOURCE)) {
      this._map.addSource(CENTRE_SOURCE, { type: "geojson", data: this._centreData || EMPTY_FC });
    }
    if (!this._map.getSource(WIND_SOURCE)) {
      this._map.addSource(WIND_SOURCE, { type: "geojson", data: this._windData || EMPTY_FC });
    }
  }

  _windLabelVisibility() {
    return this._config.show_wind && this._config.show_wind_speed ? "visible" : "none";
  }

  _applyWindVisibility() {
    if (!this._map || !this._loaded) return;
    this._map.setLayoutProperty(WIND_LAYER, "visibility", this._config.show_wind ? "visible" : "none");
    this._map.setLayoutProperty(WIND_LABEL_LAYER, "visibility", this._windLabelVisibility());
  }

  // Builds the arrow image from the current colours and outline width, or replaces the existing one.
  _setWindImage() {
    const img = windArrowImage(
      this._colour("wind_colour"),
      this._colour("wind_outline_colour"),
      Math.max(0, Number(this._config.wind_outline_width) || 0)
    );
    if (this._map.hasImage(WIND_IMAGE)) {
      this._map.updateImage(WIND_IMAGE, img);
    } else {
      this._map.addImage(WIND_IMAGE, img);
    }
  }

  // Layers in drawing order: wind arrows, shapes, outlines, circles, labels.
  _addLayers() {
    const map = this._map;
    this._setWindImage();
    if (!map.getLayer(WIND_LAYER)) {
      map.addLayer({
        id: WIND_LAYER,
        type: "symbol",
        source: WIND_SOURCE,
        layout: {
          "icon-image": WIND_IMAGE,
          "icon-rotate": ["get", "rotation"],
          "icon-rotation-alignment": "map",
          "icon-size": Number(this._config.wind_size),
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          visibility: this._config.show_wind ? "visible" : "none",
        },
        paint: {
          "icon-opacity": Number(this._config.wind_opacity),
        },
      });
    }
    if (!map.getLayer(WIND_LABEL_LAYER)) {
      map.addLayer({
        id: WIND_LABEL_LAYER,
        type: "symbol",
        source: WIND_SOURCE,
        layout: {
          // Speed is stored in m/s; show km/h.
          "text-field": ["to-string", ["round", ["*", ["get", "speed"], 3.6]]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
          "text-allow-overlap": true,
          "text-ignore-placement": true,
          visibility: this._windLabelVisibility(),
        },
        paint: {
          "text-color": this._colour("wind_label_colour"),
          "text-opacity": Number(this._config.wind_opacity),
        },
      });
    }
    if (!map.getLayer(FILL_LAYER)) {
      map.addLayer({
        id: FILL_LAYER,
        type: "fill",
        source: POLY_SOURCE,
        paint: { "fill-color": this._typeColourExpr(), "fill-opacity": this._shapeOpacityExpr() },
      });
    }
    if (!map.getLayer(OUTLINE_LAYER)) {
      map.addLayer({
        id: OUTLINE_LAYER,
        type: "line",
        source: POLY_SOURCE,
        paint: {
          "line-color": this._colour("outline_colour"),
          "line-width": Number(this._config.outline_width),
        },
      });
    }
    if (!map.getLayer(CIRCLE_LAYER)) {
      map.addLayer({
        id: CIRCLE_LAYER,
        type: "circle",
        source: CENTRE_SOURCE,
        filter: ["!=", ["get", "is_point"], true],
        paint: {
          "circle-radius": this._circleRadiusExpr(),
          "circle-color": this._typeColourExpr(),
          "circle-opacity": this._circleOpacityExpr(),
          "circle-stroke-color": this._colour("outline_colour"),
          "circle-stroke-width": Number(this._config.outline_width),
        },
      });
    }
    // Incident points: no boundary to fade into, so they stay filled at every zoom.
    if (!map.getLayer(POINT_LAYER)) {
      map.addLayer({
        id: POINT_LAYER,
        type: "circle",
        source: CENTRE_SOURCE,
        filter: ["==", ["get", "is_point"], true],
        paint: {
          "circle-radius": this._circleRadiusExpr(),
          "circle-color": this._typeColourExpr(),
          "circle-opacity": 0.9,
          "circle-stroke-color": this._colour("outline_colour"),
          "circle-stroke-width": Number(this._config.outline_width),
        },
      });
    }
    if (!map.getLayer(LABEL_LAYER)) {
      map.addLayer({
        id: LABEL_LAYER,
        type: "symbol",
        source: CENTRE_SOURCE,
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
          "text-allow-overlap": false,
          visibility: this._config.show_labels ? "visible" : "none",
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#000000",
          "text-halo-width": 1.5,
        },
      });
    }
  }

  // Updates paint and layout on the existing layers.
  _applyPaint() {
    if (!this._map || !this._loaded) return;
    const c = this._config;
    const m = this._map;
    const outline = this._colour("outline_colour");
    m.setPaintProperty(FILL_LAYER, "fill-color", this._typeColourExpr());
    m.setPaintProperty(FILL_LAYER, "fill-opacity", this._shapeOpacityExpr());
    m.setPaintProperty(OUTLINE_LAYER, "line-color", outline);
    m.setPaintProperty(OUTLINE_LAYER, "line-width", Number(c.outline_width));
    m.setPaintProperty(CIRCLE_LAYER, "circle-radius", this._circleRadiusExpr());
    m.setPaintProperty(CIRCLE_LAYER, "circle-color", this._typeColourExpr());
    m.setPaintProperty(CIRCLE_LAYER, "circle-opacity", this._circleOpacityExpr());
    m.setPaintProperty(CIRCLE_LAYER, "circle-stroke-color", outline);
    m.setPaintProperty(CIRCLE_LAYER, "circle-stroke-width", Number(c.outline_width));
    for (const [prop, value] of [
      ["circle-radius", this._circleRadiusExpr()],
      ["circle-color", this._typeColourExpr()],
      ["circle-stroke-color", outline],
      ["circle-stroke-width", Number(c.outline_width)],
    ]) {
      if (m.getLayer(POINT_LAYER)) m.setPaintProperty(POINT_LAYER, prop, value);
    }
    m.setLayoutProperty(WIND_LAYER, "icon-size", Number(c.wind_size));
    this._applyWindVisibility();
    m.setPaintProperty(WIND_LABEL_LAYER, "text-color", this._colour("wind_label_colour"));
    m.setPaintProperty(WIND_LABEL_LAYER, "text-opacity", Number(c.wind_opacity));
    m.setPaintProperty(WIND_LAYER, "icon-opacity", Number(c.wind_opacity));
    this._setWindImage();
    m.setLayoutProperty(LABEL_LAYER, "visibility", c.show_labels ? "visible" : "none");
    m.resize();
    this._rebuildWindArrows();
  }

  _applyProjection() {
    if (!this._map) return;
    const type = this._config.projection === "mercator" ? "mercator" : "globe";
    this._map.setProjection({ type });
  }

  // Re-adds the layers after a basemap change, since setStyle clears them.
  _restoreLayers() {
    this._addSources();
    this._addLayers();
    this._applyPaint();
    this._update();
  }

  _update() {
    this._map?.getSource(POLY_SOURCE)?.setData(this._polyData || EMPTY_FC);
    this._map?.getSource(CENTRE_SOURCE)?.setData(this._centreData || EMPTY_FC);
    this._map?.getSource(WIND_SOURCE)?.setData(this._windData || EMPTY_FC);
  }

  // Applies settings that can change after the map exists.
  _applyConfigChanges(initial = false) {
    const c = this._config;
    const map = this.querySelector(".fgc-map");
    const wrap = this.querySelector(".fgc-wrap");
    if (map) map.style.height = `${c.height}px`;
    this._renderCredits();
    this._syncMapControls();
    if (wrap) wrap.style.height = "";
    this._applyDetailsMode();
    if (!c.show_hover) this._hideHover();
    if (initial || !this._map || !this._loaded) return;

    this._syncEditorView();
    this._buildFireData();

    const feedKey = [c.arcgis_url, c.refresh_minutes].join("|");
    if (feedKey !== this._appliedFeedKey) this._startRefresh();

    const windKey = [!!c.show_wind, c.wind_refresh_minutes].join("|");
    if (windKey !== this._appliedWindKey) this._applyWind();

    if (c.basemap !== this._appliedBasemap) {
      this._appliedBasemap = c.basemap;
      this._map.setStyle(buildStyle(c.basemap));
      this._map.once("styledata", () => {
        this._applyProjection();
        this._restoreLayers();
      });
    } else {
      this._applyProjection();
      this._applyPaint();
    }
  }

  // ----- View saving ------------------------------------------------------

  _storageKey() {
    return "fire-globe-card-view:" + (this._config.view_key || "default");
  }

  _viewKey() {
    return this._config.view_key || "default";
  }

  // The saved "default view" from this browser, or null.
  _savedView() {
    try {
      const saved = JSON.parse(localStorage.getItem(this._storageKey()));
      if (saved && isFinite(saved.lng) && isFinite(saved.lat)) {
        return {
          center: [saved.lng, saved.lat],
          zoom: saved.zoom ?? Number(this._config.zoom),
          cfgCentre: saved.cfg_centre ?? null,
          cfgZoom: saved.cfg_zoom ?? null,
        };
      }
    } catch (err) {
      // Ignore unreadable saved data and use the default view.
    }
    return null;
  }

  // The saved default view, with each part dropped if the editor has changed that setting since
  // the view was saved. Editor changes therefore still win, but the saved zoom and centre are not
  // hidden just because the card has a zoom or centre in its config.
  _defaultView() {
    const saved = this._savedView();
    if (!saved) return null;
    const u = this._userConfig || {};
    const centreOk = sameCentre(editorCentre(u), saved.cfgCentre);
    const zoomOk = editorZoom(u) === saved.cfgZoom;
    return { center: centreOk ? saved.center : null, zoom: zoomOk ? saved.zoom : null };
  }

  // Start-up view. An editor centre or zoom that has changed since the card last saw it wins.
  // Otherwise the view the map was last left at on this page is kept. Failing that, the saved
  // default view, then the editor values, then the card default.
  _startView() {
    const u = this._userConfig || {};
    const key = this._viewKey();
    const live = LIVE_VIEWS.get(key);
    const cfgCenter = editorCentre(u);
    const cfgZoom = editorZoom(u);
    const seen = live?.seen;
    const centreChanged = !!live && !sameCentre(cfgCenter, seen.center);
    const zoomChanged = !!live && cfgZoom !== seen.zoom;
    const saved = this._defaultView();

    let center;
    if (centreChanged && cfgCenter) center = cfgCenter;
    else if (live?.center) center = live.center;
    else if (saved?.center) center = saved.center;
    else if (cfgCenter) center = cfgCenter;
    else center = [Number(this._config.center_lng), Number(this._config.center_lat)];

    let zoom;
    if (zoomChanged && cfgZoom != null) zoom = cfgZoom;
    else if (live?.zoom != null) zoom = live.zoom;
    else if (saved?.zoom != null) zoom = saved.zoom;
    else if (cfgZoom != null) zoom = cfgZoom;
    else zoom = Number(this._config.zoom);

    LIVE_VIEWS.set(key, { center, zoom, seen: { center: cfgCenter, zoom: cfgZoom } });
    return { center, zoom };
  }

  // Flies back to the saved default view if there is one, then the editor values, then the
  // built-in default.
  _resetView() {
    if (!this._map) return;
    const u = this._userConfig || {};
    const saved = this._defaultView();
    const center =
      saved?.center ||
      editorCentre(u) ||
      [Number(RENDER_DEFAULTS.center_lng), Number(RENDER_DEFAULTS.center_lat)];
    const zoom = saved?.zoom ?? editorZoom(u) ?? Number(RENDER_DEFAULTS.zoom);
    this._map.flyTo({ center, zoom, duration: 800 });
  }

  // Remembers where the map is now, so a rebuilt card can start there.
  _recordView() {
    const live = LIVE_VIEWS.get(this._viewKey());
    if (!live || !this._map) return;
    const c = this._map.getCenter();
    live.center = [c.lng, c.lat];
    live.zoom = this._map.getZoom();
  }

  // If the editor changed the centre or zoom while the card is running, move the map to match.
  _syncEditorView() {
    const live = LIVE_VIEWS.get(this._viewKey());
    if (!live || !this._map) return;
    const u = this._userConfig || {};
    const cfgCenter = editorCentre(u);
    const cfgZoom = editorZoom(u);
    if (cfgCenter && !sameCentre(cfgCenter, live.seen.center)) {
      this._map.jumpTo({ center: cfgCenter });
    }
    if (cfgZoom != null && cfgZoom !== live.seen.zoom) {
      this._map.jumpTo({ zoom: cfgZoom });
    }
    live.seen = { center: cfgCenter, zoom: cfgZoom };
  }

  _saveView() {
    const c = this._map.getCenter();
    const z = Math.round(this._map.getZoom() * 100) / 100;
    const lat = c.lat.toFixed(4);
    const lng = c.lng.toFixed(4);
    const u = this._userConfig || {};
    localStorage.setItem(
      this._storageKey(),
      JSON.stringify({
        lng: c.lng,
        lat: c.lat,
        zoom: z,
        cfg_centre: editorCentre(u),
        cfg_zoom: editorZoom(u),
      })
    );

    const btn = this.querySelector(".fgc-save");
    btn.textContent = "Saved ✓";
    setTimeout(() => (btn.textContent = "Set as default view"), 1500);

    this._setPanelVisible(true);
    this._detailsEl.innerHTML = `
      <strong>View saved in this browser</strong>
      <div style="margin-top:6px;opacity:.85;">
        Centre latitude: ${lat}<br>
        Centre longitude: ${lng}<br>
        Zoom: ${z}
      </div>
      <div style="margin-top:8px;opacity:.7;font-size:12px;">
        To keep this view on every device, enter these values in the card editor
        (Centre latitude, Centre longitude and Starting zoom). Editor values take priority over the saved view.
      </div>`;
  }

  // ----- Interaction ------------------------------------------------------

  _featureAt(point) {
    const features = this._map.queryRenderedFeatures(
      [
        [point.x - 8, point.y - 8],
        [point.x + 8, point.y + 8],
      ],
      { layers: CLICKABLE }
    );
    return features[0] || null;
  }

  _handleHover(e) {
    if (!this._config.show_hover || window.matchMedia("(hover: none)").matches) return;
    try {
      const feature = this._featureAt(e.point);
      this._map.getCanvas().style.cursor = feature ? "pointer" : "";
      if (!feature) return this._hideHover();

      const p = feature.properties;
      const lines = [
        p.fire_type,
        p.area_ha != null && `${Number(p.area_ha).toLocaleString(undefined, { maximumFractionDigits: 1 })} ha`,
        p.state,
        p.agency,
        p.capt_date && `Captured ${this._fmtDate(Number(p.capt_date))}`,
      ].filter(Boolean);

      this._hoverEl.innerHTML =
        `<strong>${this._esc(displayName(p))}</strong>` +
        lines.map((l) => `<div>${this._esc(l)}</div>`).join("");

      this._hoverEl.style.left = `${e.point.x + 14}px`;
      this._hoverEl.style.top = `${e.point.y + 14}px`;
      this._hoverEl.style.display = "block";
    } catch (err) {
      console.error("fire-globe-card hover error:", err);
    }
  }

  _hideHover() {
    if (this._hoverEl) this._hoverEl.style.display = "none";
  }

  _handleClick(e) {
    this._hideHover();
    try {
      const feature = this._featureAt(e.point);
      if (!feature) return;
      if (this._config.show_details) this._showDetails(feature.properties);
    } catch (err) {
      console.error("fire-globe-card click error:", err);
    }
  }

  _showPlaceholder() {
    this._selected = null;
    const count = this._count != null ? `${this._count} active fires. ` : "";
    const updated = this._lastUpdated ? `Updated ${this._lastUpdated.toLocaleTimeString()}. ` : "";
    const status = [this._status, this._windStatus]
      .filter(Boolean)
      .map((s) => `<div style="color:#fecc00;margin-top:8px;">${this._esc(s)}</div>`)
      .join("");
    this._detailsEl.innerHTML = `
      <div style="opacity:.6;text-align:center;padding:24px 8px;">
        ${count}${updated}Click a fire on the map to see its details here.
      </div>${status}`;
    this._setPanelVisible(!!status);
    this._placeOverlay();
  }

  _showDetails(p) {
    this._selected = p;
    const rows = Object.entries(p)
      .filter(([k, v]) => !HIDDEN_FIELDS.includes(k) && v !== null && v !== undefined && v !== "")
      .map(([k, v]) => {
        const val = DATE_FIELDS.includes(k)
          ? this._fmtDate(Number(v))
          : k === "fire_name"
          ? displayName(p)
          : String(v);
        const name = FIELD_NAMES[k] || k;
        return `<div><span style="opacity:.7">${this._esc(name)}:</span> ${this._esc(val)}</div>`;
      })
      .join("");

    const sourceLine = NAME_SOURCE_LINES[p.name_source];
    const sourceHtml = sourceLine
      ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--divider-color,#444);
           opacity:.6;font-size:11px;">${this._esc(sourceLine)}</div>`
      : "";

    this._setPanelVisible(true);
    const dragStyle = this._isOverlay() ? "cursor:move;touch-action:none;" : "";
    this._detailsEl.innerHTML = `
      <div data-drag style="display:flex;justify-content:space-between;align-items:flex-start;${dragStyle}">
        <div>
          <strong style="font-size:15px;">${this._esc(displayName(p))}</strong>
          <div style="opacity:.6;font-size:11px;">${this._esc(p.fire_type || "")}</div>
        </div>
        <span class="fgc-close" title="Clear selection"
              style="cursor:pointer;font-size:18px;padding:0 4px;">✕</span>
      </div>
      <div style="margin-top:8px;">${rows}</div>
      ${sourceHtml}`;

    this._detailsEl.querySelector(".fgc-close").onclick = () => this._showPlaceholder();
    this._detailsEl.scrollTop = 0;
  }

  _shortLabel(name) {
    let label = String(name || "");
    const max = Number(this._config.label_max_length) || RENDER_DEFAULTS.label_max_length;
    if (label.length > max) label = label.slice(0, max - 1) + "…";
    return label;
  }

  _fmtDate(value) {
    const d = new Date(value);
    return isNaN(d) ? String(value) : d.toLocaleString();
  }

  _esc(value) {
    return String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c]
    );
  }
}

// Editor pages. Each page lists the settings it shows; colours have their own page.
const EDITOR_PAGES = [
  { id: "map", label: "Map", fields: ["basemap", "projection", "height", "zoom", "center_lat", "center_lng"] },
  {
    id: "fires",
    label: "Fires",
    fields: [
      "arcgis_url",
      "refresh_minutes",
      "fade_start_zoom",
      "fade_end_zoom",
      "fill_opacity",
      "marker_scale",
      "marker_min",
      "marker_max",
      "outline_width",
      "show_labels",
      "label_max_length",
      "show_hover",
      "lookup_place_names",
    ],
  },
  {
    id: "sources",
    label: "Sources",
    fields: ["show_geoscience", "geo_fire_types", "show_qld_feed", "show_nsw_feed", "show_aus_emergencyapi", "aus_event_types"],
  },
  { id: "panel", label: "Panel", fields: ["show_details", "details_position", "details_height"] },
  {
    id: "wind",
    label: "Wind",
    fields: ["show_wind", "wind_spacing_px", "wind_opacity", "wind_outline_width", "show_wind_speed", "wind_size", "wind_refresh_minutes"],
  },
  { id: "colours", label: "Colours", fields: [] },
];

class FireGlobeCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._page = this._page || EDITOR_PAGES[0].id;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _schema() {
    const select = (options) => ({ select: { mode: "dropdown", options } });
    const num = (min, max, step, mode = "box") => ({ number: { min, max, step, mode } });
    const bool = { boolean: {} };
    return [
      { name: "arcgis_url", selector: { text: {} } },
      { name: "show_geoscience", selector: bool },
      { name: "geo_fire_types", selector: { select: { multiple: true, mode: "list", options: GEO_TYPE_OPTIONS } } },
      { name: "show_qld_feed", selector: bool },
      { name: "show_nsw_feed", selector: bool },
      { name: "show_aus_emergencyapi", selector: bool },
      { name: "aus_event_types", selector: { select: { multiple: true, mode: "list", options: EVENT_TYPE_OPTIONS } } },
      { name: "basemap", selector: select(BASEMAP_OPTIONS) },
      {
        name: "projection",
        selector: select([
          { value: "globe", label: "Globe" },
          { value: "mercator", label: "Flat" },
        ]),
      },
      { name: "zoom", selector: num(0.5, 10, 0.1) },
      { name: "center_lat", selector: num(-90, 90, 0.0001) },
      { name: "center_lng", selector: num(-180, 180, 0.0001) },
      { name: "height", selector: num(200, 1200, 10) },
      { name: "details_height", selector: num(0, 600, 10) },
      {
        name: "details_position",
        selector: select([
          { value: "below", label: "Below map" },
          { value: "overlay", label: "Over map (draggable)" },
        ]),
      },
      { name: "refresh_minutes", selector: num(1, 120, 1) },
      { name: "fade_start_zoom", selector: num(0, 10, 0.1) },
      { name: "fade_end_zoom", selector: num(0, 12, 0.1) },
      { name: "fill_opacity", selector: num(0, 1, 0.05) },
      { name: "marker_scale", selector: num(0.1, 3, 0.1) },
      { name: "marker_min", selector: num(1, 10, 1) },
      { name: "marker_max", selector: num(4, 40, 1) },
      { name: "outline_width", selector: num(0, 8, 0.5) },
      { name: "show_labels", selector: bool },
      { name: "label_max_length", selector: num(4, 40, 1) },
      { name: "show_hover", selector: bool },
      { name: "show_details", selector: bool },
      { name: "show_wind", selector: bool },
      { name: "wind_spacing_px", selector: num(40, 120, 5) },
      { name: "wind_opacity", selector: num(0, 1, 0.05, "slider") },
      { name: "wind_outline_width", selector: num(1, 5, 1) },
      { name: "show_wind_speed", selector: bool },
      { name: "lookup_place_names", selector: bool },
      { name: "wind_size", selector: num(0.3, 2, 0.1) },
      { name: "wind_refresh_minutes", selector: num(5, 120, 5) },
    ];
  }

  _currentPage() {
    return EDITOR_PAGES.find((pg) => pg.id === this._page) || EDITOR_PAGES[0];
  }

  _build() {
    this.innerHTML = `
      <style>
        .fgc-ed { font-size: 13px; }
        .fgc-tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px; }
        .fgc-tab {
          padding: 4px 10px; border-radius: 999px; cursor: pointer; font-size: 12px;
          border: 1px solid var(--divider-color, #555); background: transparent; color: inherit;
        }
        .fgc-tab[aria-selected="true"] {
          background: var(--primary-color, #03a9f4); border-color: transparent; color: #fff;
        }
        .fgc-swatches { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; }
        .fgc-swatch { display: flex; align-items: center; gap: 6px; }
        .fgc-swatch span { flex: 1 1 auto; font-size: 12px; }
        .fgc-swatch input[type="color"] {
          width: 30px; height: 24px; border: none; background: none; padding: 0; cursor: pointer;
        }
        .fgc-swatch input[type="text"] {
          width: 104px; padding: 3px 5px; font-family: monospace; font-size: 12px;
          border-radius: 6px; border: 1px solid var(--divider-color, #555);
          background: var(--card-background-color, #1e1e1e); color: inherit;
        }
        .fgc-hint { opacity: .7; font-size: 11px; margin: 0 0 8px; }
      </style>
      <div class="fgc-ed">
        <div class="fgc-tabs" role="tablist"></div>
        <div class="fgc-form-host"></div>
        <div class="fgc-colour-host" style="display:none;">
          <div class="fgc-hint">Pick a colour with the swatch, or type a hex value. Add two more digits for opacity (for example #e4572e for solid, #e4572e80 for half-transparent).</div>
          <div class="fgc-swatches"></div>
        </div>
      </div>`;
    this._tabsEl = this.querySelector(".fgc-tabs");
    this._formHost = this.querySelector(".fgc-form-host");
    this._colourHost = this.querySelector(".fgc-colour-host");
    this._form = document.createElement("ha-form");
    this._form.computeLabel = (s) => FIELD_LABELS[s.name] || s.name;
    this._form.computeHelper = (s) => FIELD_HELPERS[s.name];
    this._form.addEventListener("value-changed", (ev) => this._valueChanged(ev));
    this._formHost.appendChild(this._form);
  }

  _render() {
    if (!this._form) this._build();
    this._form.hass = this._hass;

    this._tabsEl.innerHTML = EDITOR_PAGES.map(
      (pg) =>
        `<button class="fgc-tab" role="tab" data-page="${pg.id}"
           aria-selected="${pg.id === this._page}">${pg.label}</button>`
    ).join("");
    this._tabsEl.querySelectorAll(".fgc-tab").forEach((btn) => {
      btn.onclick = () => {
        this._page = btn.dataset.page;
        this._render();
      };
    });

    const page = this._currentPage();
    const isColours = page.id === "colours";
    this._formHost.style.display = isColours ? "none" : "";
    this._colourHost.style.display = isColours ? "" : "none";

    if (isColours) {
      this._renderColours();
      return;
    }
    const wanted = new Set(page.fields);
    this._form.schema = this._schema().filter((s) => wanted.has(s.name));
    // Show the default for any setting not yet saved. The view centre stays blank
    // when unset, because blank means "use the saved view".
    const { center_lat, center_lng, ...displayDefaults } = RENDER_DEFAULTS;
    this._form.data = { ...displayDefaults, ...this._config };
  }

  _renderColours() {
    const grid = this._colourHost.querySelector(".fgc-swatches");
    grid.innerHTML = COLOUR_KEYS.map((key) => {
      const value = HEX_PATTERN.test(this._config[key] || "") ? this._config[key] : RENDER_DEFAULTS[key];
      return `
        <div class="fgc-swatch" data-key="${key}">
          <span>${COLOUR_LABELS[key]}</span>
          <input type="color" value="${value.slice(0, 7)}">
          <input type="text" value="${value}" maxlength="9">
        </div>`;
    }).join("");

    grid.querySelectorAll("[data-key]").forEach((row) => {
      const key = row.dataset.key;
      const picker = row.querySelector('input[type="color"]');
      const text = row.querySelector('input[type="text"]');

      picker.addEventListener("input", () => {
        // The swatch only picks the colour; keep any opacity already typed after it.
        const alpha = text.value.length === 9 ? text.value.slice(7) : "";
        text.value = picker.value + alpha;
        text.style.borderColor = "";
        this._saveColour(key, picker.value + alpha);
      });
      text.addEventListener("input", () => {
        const valid = HEX_PATTERN.test(text.value);
        text.style.borderColor = valid || text.value === "" ? "" : "#d7191c";
        if (valid) {
          picker.value = text.value.slice(0, 7);
          this._saveColour(key, text.value);
        }
      });
      text.addEventListener("blur", () => {
        // Put back the last valid value if the text is incomplete.
        if (!HEX_PATTERN.test(text.value)) {
          text.value = HEX_PATTERN.test(this._config[key] || "") ? this._config[key] : RENDER_DEFAULTS[key];
          text.style.borderColor = "";
        }
      });
    });
  }

  _saveColour(key, hex) {
    this._config = { ...this._config, [key]: hex.toLowerCase() };
    this._emit();
  }

  _valueChanged(ev) {
    ev.stopPropagation();
    // Only the settings on the current page can change here. Defaults aren't saved until changed.
    const shown = new Set(this._currentPage().fields);
    const next = { ...this._config };
    for (const [key, value] of Object.entries(ev.detail.value)) {
      if (!shown.has(key)) continue;
      const isDefault = key in RENDER_DEFAULTS && value === RENDER_DEFAULTS[key];
      if (isDefault && !(key in this._config)) continue;
      next[key] = value;
    }
    this._config = next;
    this._emit();
  }

  _emit() {
    const config = { ...this._config };
    Object.keys(config).forEach((k) => {
      if (config[k] === undefined || config[k] === "") delete config[k];
    });
    this._config = config;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        bubbles: true,
        composed: true,
        detail: { config },
      })
    );
  }
}

if (!customElements.get("fire-globe-card-editor")) {
  customElements.define("fire-globe-card-editor", FireGlobeCardEditor);
}

if (!customElements.get("fire-globe-card")) {
  customElements.define("fire-globe-card", FireGlobeCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "fire-globe-card")) {
  window.customCards.push({
    type: "fire-globe-card",
    name: "Fire Globe Card",
    description: "Globe view of Australian bushfire boundaries, coloured by fire type and sized by area, with optional DWD AICON wind arrows",
  });
}
