// What the app has found around places: the detections of camera traps and other detectors,
// and the reports people made (the API calls those interactions). The live map shows both as
// layers and the Detections and Reports pages list them.
//
// WildlifeNL only answers within 10 km of a point and has no list of detectors or of all
// detections, so the app asks circle by circle. Every place with a find is remembered in this
// browser, per server, and those places are asked first.
//
// To show everything the account may read, the app looks further by itself, in the
// background: through the view of the live map, and now and then through all of the
// Netherlands. A person can also search a view at once.
//
// Such a search by a person also asks for the animals in the area, for the managers who may
// read animals but not list the herd's sensors. Those go to store.js, which keeps the animals
// and sensors.

import { SCOPES } from "./api.js";
import { circleGrid, coverPlaces, netherlandsGrid, toPoint, toTime } from "./lib.js";
import { account, explain, hasScope } from "./session.js";
import { addFound, listsAllSensors } from "./store.js";

/** WildlifeNL answers such a query within at most this many metres of a point. */
export const MAX_RADIUS_M = 10000;
/** At most this many circles in one search. */
const MAX_CIRCLES = 300;
/** WildlifeNL allows 120 requests a minute per account; this leaves room for the other pages. */
const PACE_MS = 700;
/** The look through the Netherlands goes slower, to leave room for what a person asks. */
const SWEEP_PACE_MS = 1000;
/** A view of the live map is looked through by itself when it needs at most this many circles. */
const VIEW_CIRCLES = 30;
/** A circle in the view is asked again when the answer is this old. */
const FRESH_MS = 10 * 60 * 1000;
/** The Netherlands are looked through again when the last time is this long ago. */
const SWEEP_MS = 6 * 3600 * 1000;
const SWEEP_KEY = "wnl-detection-sweep";
const DAY = 24 * 3600 * 1000;
const DEFAULT_DAYS = 90;
/** An animal counts as in the area when its last position is this fresh. WildlifeNL sends
 * every reading of the asked period along with an animal, so the period is kept short. */
const ANIMAL_HOURS = 48;

function dateText(t) {
  return new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** `found` holds every detection of the period by ID and `reports` every report; `animals`
 * counts the animals the last search of an area found; `progress` is a line for the person
 * while a search runs; `sweep` is that line for the look through the Netherlands, which runs
 * in the background; `message` says how the last search ended when it found nothing. */
export const detections = {
  found: new Map(),
  reports: new Map(),
  animals: 0,
  from: dateText(Date.now() - DEFAULT_DAYS * DAY),
  to: dateText(Date.now()),
  busy: false,
  progress: "",
  sweep: "",
  message: "",
  loaded: false,
};

/** The kinds of finds: where the API keeps them, who may ask, where they land. Detections
 * and reports stay where they are, so their places are remembered and asked again. Animals
 * move, so they are only asked when a person searches an area, and only for an account whose
 * list of deployments does not hold them all. */
const KINDS = [
  { path: "detections", scope: SCOPES.detections, into: () => detections.found, places: "wnl-detection-places" },
  { path: "interactions", scope: SCOPES.reports, into: () => detections.reports, places: "wnl-report-places" },
  { path: "animals", scope: SCOPES.animalsNear, moving: true },
];

/** The kinds this account may ask; `area` says a person searches an area. */
function kindsFor(area) {
  return KINDS.filter((kind) => hasScope(kind.scope) && (!kind.moving || (area && !listsAllSensors())));
}

const listeners = new Set();
let run = 0;
let lastStart = 0;
/** Whether the period ends today, so a refresh on a later day moves its end along. */
let followsToday = true;
/** The reports the account made itself, which every account may read. */
let ownReports = null;

/** Calls `listener` whenever the detections or the progress change. */
export function onDetections(listener) {
  listeners.add(listener);
}

function changed() {
  for (const listener of listeners) listener();
}

function placesKey(name) {
  return `${name}:${new URL(account.session.baseUrl).host}`;
}

function placesOf(name) {
  try {
    const places = JSON.parse(localStorage.getItem(placesKey(name)) || "[]");
    return Array.isArray(places) ? places.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)) : [];
  } catch {
    return [];
  }
}

/** The places where a detector or a report was found before. */
export function knownPlaces() {
  return KINDS.filter((kind) => kind.places).flatMap((kind) => placesOf(kind.places));
}

/** Where a report happened: the place the person pointed at, else where the person stood. */
export function reportPlace(report) {
  const place = report.place || report.location;
  return place && Number.isFinite(place.latitude) && Number.isFinite(place.longitude) ? { lat: place.latitude, lng: place.longitude } : null;
}

function remember(kind, list) {
  const places = placesOf(kind.places);
  const seen = new Set(places.map((p) => `${p.lat},${p.lng}`));
  for (const item of list) {
    const point = kind.path === "detections" ? toPoint(item, "start") : reportPlace(item);
    if (!point) continue;
    const place = { lat: Math.round(point.lat * 1000) / 1000, lng: Math.round(point.lng * 1000) / 1000 };
    if (!seen.has(`${place.lat},${place.lng}`)) {
      seen.add(`${place.lat},${place.lng}`);
      places.push(place);
    }
  }
  localStorage.setItem(placesKey(kind.places), JSON.stringify(places));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** One question about one circle, paced so a long search stays under the limit of the API;
 * a "slow down" answer is waited out and tried again. `alive` says whether the search that
 * asks still runs. */
async function ask(kind, centre, alive, pace = PACE_MS) {
  const start = kind.moving ? new Date(Date.now() - ANIMAL_HOURS * 3600 * 1000).toISOString() : new Date(toTime(`${detections.from}T00:00`)).toISOString();
  const end = kind.moving ? new Date().toISOString() : new Date(toTime(`${detections.to}T23:59:59`)).toISOString();
  for (let attempt = 0; attempt < 4 && alive(); attempt++) {
    const pause = lastStart + pace - Date.now();
    lastStart = Math.max(Date.now(), lastStart + pace);
    if (pause > 0) await wait(pause);
    if (!alive()) return [];
    try {
      return await account.api.around(kind.path, { start, end, latitude: centre.lat, longitude: centre.lng, radius: MAX_RADIUS_M });
    } catch (error) {
      if (error.status !== 429) throw error;
      if (detections.busy) detections.progress = "WildlifeNL asks to slow down, waiting 20 seconds…";
      changed();
      await wait(20000);
    }
  }
  return [];
}

/** Puts an answer where it belongs and remembers that the circle was asked. Returns how
 * many finds are new. */
function take(kind, centre, list) {
  if (centre.key) asked.set(`${kind.path}|${centre.key}`, Date.now());
  if (kind.moving) {
    const animals = addFound(list);
    detections.animals += animals;
    return animals;
  }
  const into = kind.into();
  const before = into.size;
  for (const item of list) into.set(item.ID, item);
  if (list.length) remember(kind, list);
  return into.size - before;
}

// ---------------------------------------------------------------------------------------------
// Looking by itself: the view of the live map first, then the rest of the Netherlands

/** When each circle was last asked, per kind: `detections|row:col`. */
const asked = new Map();
/** `view` holds the circles of the view of the live map, `rest` what is left of the look
 * through the Netherlands as `{kind, centre}`, `total` how many that were at the start. */
const background = { run: 1, worker: 0, view: [], rest: [], total: 0 };
/** Whether the person stopped the look through the Netherlands; it then waits for a new load. */
let stopped = false;

function sweepKey() {
  return `${SWEEP_KEY}:${new URL(account.session.baseUrl).host}`;
}

/** Whether a look through the Netherlands is still good for the period: it ended under six
 * hours ago and went back as far as the period does. */
function sweepHolds() {
  try {
    const last = JSON.parse(localStorage.getItem(sweepKey()) || "null");
    return Boolean(last && Date.now() - last.at < SWEEP_MS && last.from <= detections.from);
  } catch {
    return false;
  }
}

function nextJob() {
  const due = (kind, centre) => Date.now() - (asked.get(`${kind.path}|${centre.key}`) || 0) >= FRESH_MS;
  for (const kind of kindsFor(false)) {
    const centre = background.view.find((item) => due(kind, item));
    if (centre) return { kind, centre, pace: PACE_MS };
  }
  while (background.rest.length) {
    const job = background.rest.shift();
    if (due(job.kind, job.centre)) return { ...job, pace: SWEEP_PACE_MS };
  }
  return null;
}

function sweepText() {
  return background.total ? `Looking through the Netherlands: ${background.total - background.rest.length} of ${background.total} areas` : "";
}

/** Asks what is due, one circle at a time, until nothing is left. One worker at a time. */
async function work() {
  if (background.worker === background.run) return;
  const mine = background.run;
  const alive = () => mine === background.run;
  background.worker = mine;
  try {
    for (let job = nextJob(); job && alive(); job = nextJob()) {
      const list = await ask(job.kind, job.centre, alive, job.pace);
      if (!alive()) return;
      const fresh = take(job.kind, job.centre, list);
      const text = sweepText();
      // a line that moves with every circle would draw the pages again every second
      const tell = fresh || !background.rest.length || (background.total - background.rest.length) % 5 === 0;
      if (tell) {
        detections.sweep = text;
        if (fresh) detections.message = "";
        changed();
      }
    }
    if (!alive()) return;
    if (background.total) {
      // the whole country was asked: from now on the remembered places hold everything
      background.total = 0;
      detections.sweep = "";
      localStorage.setItem(sweepKey(), JSON.stringify({ at: Date.now(), from: detections.from }));
      if (!detections.busy && !detections.found.size && !detections.reports.size) detections.message = NOTHING;
      changed();
    }
  } catch (error) {
    const text = explain(error);
    if (!alive()) return;
    background.rest = [];
    background.total = 0;
    detections.sweep = "";
    if (text) detections.message = text;
    changed();
  } finally {
    if (background.worker === mine) background.worker = 0;
  }
}

const NOTHING = "Nothing in this period in the Netherlands. For a place outside the Netherlands, go there on the live map.";

/** Starts the look through the Netherlands, unless the last one still holds; `force` starts
 * it anyway. Detections go first, then the reports. */
function sweep(force = false) {
  const kinds = kindsFor(false);
  if (!kinds.length || background.total || (!force && (stopped || sweepHolds()))) return;
  const centres = netherlandsGrid(MAX_RADIUS_M);
  background.rest = kinds.flatMap((kind) => centres.map((centre) => ({ kind, centre })));
  background.total = background.rest.length;
  detections.sweep = sweepText();
  work();
}

/** The live map tells what it shows, the box `{south, west, north, east}`: the app looks
 * there for detections and reports by itself. A view that needs too many searches is left
 * to the look through the Netherlands. */
export function lookAt(box) {
  if (!account.session || !box || !kindsFor(false).length) return;
  const centres = circleGrid(box, MAX_RADIUS_M);
  background.view = centres.length > VIEW_CIRCLES ? [] : centres;
  work();
}

// ---------------------------------------------------------------------------------------------
// Searching because a person asks, or to load the known places

async function search(centres, label, area = false) {
  const mine = ++run;
  const kinds = kindsFor(area);
  detections.busy = true;
  detections.message = "";
  detections.animals = 0;
  let done = 0;
  try {
    for (const centre of centres) {
      if (mine !== run) return;
      detections.progress = centres.length > 1 ? `${label} ${done + 1} of ${centres.length}` : "Searching…";
      changed();
      for (const kind of kinds) {
        const list = await ask(kind, centre, () => mine === run);
        if (mine !== run) return;
        take(kind, centre, list);
      }
      done++;
    }
  } catch (error) {
    const text = explain(error);
    if (mine === run && text) detections.message = text;
  }
  if (mine !== run) return;
  detections.busy = false;
  detections.progress = "";
  // while the Netherlands are looked through, that line says how far the app is
  if (!detections.found.size && !detections.reports.size && !detections.animals && !detections.message && !background.total) {
    detections.message = area ? "Nothing found there in this period." : NOTHING;
  }
  changed();
}

/** Reads the reports the account made itself, once, and puts them with the reports found on
 * the map, so they are a layer of the live map for every account; `force` reads them again. */
export async function loadOwnReports(force = false) {
  if (!ownReports || force) ownReports = await account.api.list("/interactions/me/");
  for (const report of ownReports) detections.reports.set(report.ID, report);
  changed();
}

/** Adds detections and reports that came from elsewhere than a search: what WildlifeNL says is
 * near a position the account shared. */
export function addFinds({ found, reports }) {
  for (const item of found) detections.found.set(item.ID, item);
  for (const item of reports) detections.reports.set(item.ID, item);
  if (found.length || reports.length) changed();
}

/** Loads the period, once: the known places first, and then, in the background, the rest of
 * the Netherlands when the last look through it no longer holds. `force` loads it again, and
 * `everywhere` then also looks through the Netherlands again. */
export function loadDetections(force = false, everywhere = false) {
  if (detections.loaded && !force) return;
  detections.loaded = true;
  detections.found.clear();
  detections.reports.clear();
  asked.clear();
  for (const report of ownReports || []) detections.reports.set(report.ID, report); // these do not depend on the period
  // a look through the Netherlands that runs is for another period, or is asked again
  background.run++;
  background.rest = [];
  background.total = 0;
  detections.sweep = "";
  stopped = false;
  sweep(everywhere);
  const centres = coverPlaces(knownPlaces(), MAX_RADIUS_M * 0.9);
  if (centres.length) return search(centres, "Loading known area");
  run++;
  detections.busy = false;
  detections.progress = "";
  detections.message = background.total ? "" : NOTHING;
  changed();
}

/** Asks the known places again, without clearing what is shown: what is new is added. A
 * period that ends today moves its end along with the day. Nothing happens while a search
 * runs, and a search that starts ends this one. After that the view of the live map is asked
 * again where its answers got old, and the Netherlands when that is due. */
export async function refreshDetections() {
  if (!detections.loaded || detections.busy) return;
  if (followsToday) detections.to = dateText(Date.now());
  const mine = run;
  const kinds = kindsFor(false);
  for (const centre of coverPlaces(knownPlaces(), MAX_RADIUS_M * 0.9)) {
    for (const kind of kinds) {
      const list = await ask(kind, centre, () => mine === run);
      if (mine !== run) return;
      take(kind, centre, list);
    }
  }
  if (detections.found.size || detections.reports.size) detections.message = "";
  changed();
  sweep();
  work();
}

/** Changes the period, as two `yyyy-mm-dd` dates, and loads it. */
export function setPeriod(from, to) {
  if (!(toTime(`${from}T00:00`) <= toTime(`${to}T23:59:59`))) {
    detections.message = "The period must end after it starts.";
    return changed();
  }
  detections.from = from;
  detections.to = to;
  followsToday = to === dateText(Date.now());
  loadDetections(true);
}

/** Whether a search of an area also looks for animals for this account. */
export function searchesAnimals() {
  return kindsFor(true).some((kind) => kind.moving);
}

/** Searches the box `{south, west, north, east}` circle by circle. Returns a text when the
 * box is too large to search. */
export function searchBox(box) {
  const centres = circleGrid(box, MAX_RADIUS_M);
  const minutes = Math.ceil((MAX_CIRCLES * kindsFor(true).length * PACE_MS) / 60000);
  if (centres.length > MAX_CIRCLES) return `This view needs ${centres.length} searches. Zoom in until it needs at most ${MAX_CIRCLES}, which takes about ${minutes} minutes.`;
  detections.loaded = true;
  search(centres, "Searching area", true);
  return "";
}

/** Stops the search that runs, and the look through the Netherlands. */
export function stopSearch() {
  run++;
  background.run++;
  background.rest = [];
  background.total = 0;
  stopped = true;
  detections.busy = false;
  detections.progress = "";
  detections.sweep = "";
  changed();
}

export function speciesName(detection) {
  return (detection.species && (detection.species.commonName || detection.species.name)) || "Unknown";
}

/** `[key, count]` pairs of a list, most first. */
export function counted(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** The detectors of a list of detections: one per deployment and place, with what it saw. */
export function detectorsOf(list = [...detections.found.values()]) {
  const sites = new Map();
  for (const detection of list) {
    const point = toPoint(detection, "start");
    if (!point) continue;
    const id = `${detection.deploymentID}|${point.lat.toFixed(4)}|${point.lng.toFixed(4)}`;
    const site = sites.get(id) || { id, name: detection.deploymentID, lat: point.lat, lng: point.lng, latest: 0, detections: [] };
    site.latest = Math.max(site.latest, point.t);
    site.detections.push(detection);
    sites.set(id, site);
  }
  return [...sites.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Forgets the detections of the account that signed out; the remembered places stay. */
export function resetDetections() {
  run++;
  background.run++;
  background.view = [];
  background.rest = [];
  background.total = 0;
  asked.clear();
  stopped = false;
  detections.sweep = "";
  detections.found.clear();
  detections.reports.clear();
  ownReports = null;
  detections.animals = 0;
  detections.from = dateText(Date.now() - DEFAULT_DAYS * DAY);
  detections.to = dateText(Date.now());
  followsToday = true;
  detections.busy = false;
  detections.progress = "";
  detections.message = "";
  detections.loaded = false;
}
