import assert from "node:assert/strict";
import { test } from "node:test";

import { BUCKETS, ago, countdownText, mergeReadings, apiOperations, formBody, formFields, formValues, localInput, operationLabel, webLink, copyBodies, experimentStatus, readiness, whyLocked, answeredOf, openQuestion, questionOrder, responseBodies, circleGrid, coverPlaces, netherlandsGrid, sensorOfAnimal, databaseModel, fieldKind, speciesIcon, autoBucket, bucketSeries, buildHash, distanceMeters, flatten, formatDistance, leadingObjects, metricSeries, parseHash, problemText, toCsv, toPoint, toTime, trackLength, trackOf, withinWindow } from "../assets/js/lib.js";

const T0 = Date.parse("2026-11-21T10:00:00Z");

test("toTime reads ISO text, seconds and milliseconds", () => {
  assert.equal(toTime("2026-11-21T10:00:00Z"), T0);
  assert.equal(toTime(T0 / 1000), T0);
  assert.equal(toTime(String(T0)), T0);
  assert.ok(Number.isNaN(toTime("")));
  assert.ok(Number.isNaN(toTime("not a date")));
});

test("flatten gives dotted keys, keeps arrays and drops $schema", () => {
  assert.deepEqual(flatten({ $schema: "x", a: 1, location: { latitude: 52, longitude: 5 }, list: [1, 2] }), {
    a: 1,
    "location.latitude": 52,
    "location.longitude": 5,
    list: [1, 2],
  });
});

test("toCsv quotes commas, quotes and line breaks", () => {
  assert.equal(toCsv([{ a: 'say "hi"', b: "x,y" }, { a: null, b: [1] }]), 'a,b\n"say ""hi""","x,y"\n,[1]');
});

test("toPoint reads a reading and a detection", () => {
  const reading = toPoint({ sensorID: "A1", timestamp: "2026-11-21T10:00:00Z", location: { latitude: 52.1, longitude: 5.3 } });
  assert.deepEqual([reading.t, reading.lat, reading.lng], [T0, 52.1, 5.3]);
  assert.equal(reading.raw.sensorID, "A1");
  const detection = toPoint({ start: "2026-11-21T10:00:00Z", location: { latitude: 52.1, longitude: 5.3 } }, "start");
  assert.equal(detection.t, T0);
});

test("toPoint refuses records without a time or a location", () => {
  assert.equal(toPoint({ sensorID: "A1", timestamp: "2026-11-21T10:00:00Z", temperature: 12 }), null);
  assert.equal(toPoint({ location: { latitude: 52, longitude: 5 } }), null);
  assert.equal(toPoint({ timestamp: "2026-11-21T10:00:00Z", location: { latitude: 520, longitude: 5 } }), null);
  assert.equal(toPoint({ timestamp: "2026-11-21T10:00:00Z", location: { latitude: 52 } }), null);
  assert.equal(toPoint(null), null);
});

test("withinWindow keeps both bounds and treats a missing bound as open", () => {
  const items = [{ t: 1 }, { t: 2 }, { t: 3 }];
  assert.deepEqual(withinWindow(items, 2, 3), [{ t: 2 }, { t: 3 }]);
  assert.deepEqual(withinWindow(items, NaN, 1), [{ t: 1 }]);
  assert.deepEqual(withinWindow(items, NaN, NaN).length, 3);
});

test("ago describes the past in the largest unit", () => {
  assert.equal(ago(T0 - 30 * 1000, T0), "just now");
  assert.equal(ago(T0 - 5 * 60 * 1000, T0), "5 minutes ago");
  assert.equal(ago(T0 - 3600 * 1000, T0), "1 hour ago");
  assert.equal(ago(T0 - 3 * 86400 * 1000, T0), "3 days ago");
  assert.equal(ago(NaN, T0), "");
});

test("problemText prefers the server's own explanation", () => {
  assert.equal(problemText(401, { title: "Unauthorized", status: 401, detail: "Invalid bearer token." }), "Invalid bearer token.");
  assert.equal(problemText(422, { title: "Unprocessable Entity", errors: [{ location: "body.email", message: "expected string to be RFC 5322 email" }] }), "Unprocessable Entity body.email: expected string to be RFC 5322 email");
  assert.equal(problemText(400, { detail: "LOGIN_BAD_CREDENTIALS" }), "LOGIN_BAD_CREDENTIALS");
  assert.equal(problemText(502, "<html>Bad gateway</html>"), "<html>Bad gateway</html>");
  assert.equal(problemText(500, null), "The server answered 500");
});

const reading = (minutes, extra) => ({ sensorID: "A1", timestamp: new Date(T0 + minutes * 60000).toISOString(), ...extra });

test("distanceMeters is close to the known length of a degree", () => {
  const metres = distanceMeters({ lat: 52, lng: 5 }, { lat: 53, lng: 5 });
  assert.ok(Math.abs(metres - 111195) < 100, String(metres));
  assert.equal(distanceMeters({ lat: 52, lng: 5 }, { lat: 52, lng: 5 }), 0);
});

test("trackOf keeps located readings in time order and trackLength adds the legs", () => {
  const track = trackOf([
    reading(20, { location: { latitude: 52.02, longitude: 5 } }),
    reading(10, { temperature: 11 }),
    reading(0, { location: { latitude: 52, longitude: 5 } }),
    reading(10, { location: { latitude: 52.01, longitude: 5 } }),
  ]);
  assert.deepEqual(track.map((p) => p.lat), [52, 52.01, 52.02]);
  assert.ok(Math.abs(trackLength(track) - 2224) < 5, String(trackLength(track)));
  assert.equal(trackLength([]), 0);
});

test("metricSeries reads values, skips readings without one and sorts by time", () => {
  const readings = [reading(10, { temperature: 12 }), reading(0, { temperature: 10 }), reading(5, { altitude: 3 }), reading(7, { accelero: { x: 1, y: 2, z: 3 } })];
  assert.deepEqual(metricSeries(readings, "temperature"), [[T0, 10], [T0 + 600000, 12]]);
  assert.deepEqual(metricSeries(readings, "accelero.z"), [[T0 + 420000, 3]]);
  assert.deepEqual(metricSeries(readings, "altitude"), [[T0 + 300000, 3]]);
});

test("metricSeries derives speed from fixes in a row", () => {
  const readings = [reading(0, { location: { latitude: 52, longitude: 5 } }), reading(60, { location: { latitude: 52.01, longitude: 5 } }), reading(60, { location: { latitude: 52.01, longitude: 5 } })];
  const speed = metricSeries(readings, "speed");
  assert.equal(speed.length, 1); // the second fix at the same moment gives no speed
  assert.equal(speed[0][0], T0 + 3600000);
  assert.ok(Math.abs(speed[0][1] - 1.112) < 0.01, String(speed[0][1]));
});

test("bucketSeries takes the mean per bucket and passes raw data through", () => {
  const series = [[T0, 10], [T0 + 60000, 20], [T0 + 3600000, 7]];
  assert.deepEqual(bucketSeries(series, BUCKETS["1h"]), [[T0, 15], [T0 + 3600000, 7]]);
  assert.equal(bucketSeries(series, BUCKETS.raw), series);
});

test("autoBucket widens with the period", () => {
  const day = 86400000;
  assert.equal(autoBucket(day), "raw");
  assert.equal(autoBucket(7 * day), "15m");
  assert.equal(autoBucket(30 * day), "1h");
  assert.equal(autoBucket(90 * day), "6h");
  assert.equal(autoBucket(Infinity), "1d");
});

test("parseHash and buildHash agree", () => {
  assert.deepEqual(parseHash("#/sensors/70B3%2F1?range=168&track=1"), { page: "sensors", id: "70B3/1", sub: "", query: { range: "168", track: "1" } });
  assert.deepEqual(parseHash(""), { page: "", id: "", sub: "", query: {} });
  assert.deepEqual(parseHash("#/data/species/abc-1"), { page: "data", id: "species", sub: "abc-1", query: {} });
  assert.equal(buildHash("sensors", "70B3/1", { range: 168, empty: "" }), "#/sensors/70B3%2F1?range=168");
  assert.equal(buildHash("map"), "#/map");
  const hash = buildHash("explore", "", { sensors: "A,B", metrics: "temperature" });
  assert.deepEqual(parseHash(hash).query, { sensors: "A,B", metrics: "temperature" });
});

test("formatDistance picks metres or kilometres", () => {
  assert.equal(formatDistance(340.4), "340 m");
  assert.equal(formatDistance(1234), "1.2 km");
  assert.equal(formatDistance(45678), "46 km");
  assert.equal(formatDistance(NaN), "");
});

test("leadingObjects reads the whole objects of a cut-off array", () => {
  const full = JSON.stringify([{ a: 1, nested: { b: "x}y" } }, { c: 'quote " and brace {' }, { d: [1, { e: 2 }] }]);
  assert.equal(leadingObjects(full).length, 3);
  assert.deepEqual(leadingObjects(full.slice(0, full.indexOf('{"d"') + 8)), [{ a: 1, nested: { b: "x}y" } }, { c: 'quote " and brace {' }]);
  assert.deepEqual(leadingObjects('[{"a":1},{"b":"cut'), [{ a: 1 }]);
  assert.deepEqual(leadingObjects("null"), []);
  assert.deepEqual(leadingObjects(""), []);
});

test("speciesIcon picks an icon by the Latin name", () => {
  assert.equal(speciesIcon("Canis lupus"), "wolf");
  assert.equal(speciesIcon("Canis aureus"), "canid");
  assert.equal(speciesIcon("Vulpes vulpes"), "canid");
  assert.equal(speciesIcon("Sus scrofa"), "wild_boar");
  assert.equal(speciesIcon(" Bos taurus "), "cow");
  assert.equal(speciesIcon("Castor fiber"), "generic");
  assert.equal(speciesIcon(""), "sensor");
});

test("fieldKind describes a field in plain words", () => {
  assert.equal(fieldKind({ type: "string", format: "date-time" }), "date and time");
  assert.equal(fieldKind({ type: "string", format: "uuid" }), "ID");
  assert.equal(fieldKind({ type: ["string", "null"], enum: ["visual", "acoustic"] }), "one of: visual, acoustic");
  assert.equal(fieldKind({ type: "number", format: "double" }), "number");
  assert.equal(fieldKind({ type: "boolean" }), "yes or no");
  assert.equal(fieldKind({ $ref: "#/components/schemas/Point" }), "place on the map");
  assert.equal(fieldKind({ type: ["array", "null"], items: { $ref: "#/components/schemas/Point" } }), "outline on the map");
  assert.equal(fieldKind({ type: ["array", "null"], items: { $ref: "#/components/schemas/BorneSensorReading" } }, () => "Sensor reading"), "list of sensor readings");
});

test("databaseModel finds the tables, their fields and their links", () => {
  const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
  const model = databaseModel({
    paths: { "/gadget/{id}": { get: { responses: { 200: { content: { "application/json": { schema: ref("Gadget") } } } } } } },
    components: {
      schemas: {
        Point: { properties: { latitude: { type: "number" }, longitude: { type: "number" } } },
        Species: { properties: { ID: { type: "string", format: "uuid" }, name: { type: "string", description: "The Latin binomen." } } },
        Animal: { properties: { $schema: { type: "string" }, ID: { type: "string", format: "uuid" }, species: ref("Species"), speciesID: { type: "string", writeOnly: true }, location: ref("Point") } },
        AnimalRecord: { properties: { ID: { type: "string" } } },
        BorneSensorDeployment: { properties: { sensorID: { type: "string" }, animal: ref("Animal"), borneSensorReadings: { type: ["array", "null"], items: ref("BorneSensorReading") } } },
        BorneSensorReading: { properties: { sensorID: { type: "string" }, userID: { type: "string" }, location: ref("Point") } },
        User: { properties: { ID: { type: "string" }, name: { type: "string" } } },
        Gadget: { properties: { ID: { type: "string" }, userID: { type: "string" } } },
        ErrorModel: { properties: { ID: { type: "string" } } },
      },
    },
  });
  assert.deepEqual(model.tables.map((t) => t.name), ["Species", "Animal", "BorneSensorDeployment", "BorneSensorReading", "User", "Gadget"]);
  assert.deepEqual(model.groups, ["Animals and sensors", "People", "Areas", "Reports", "Alarms and messages", "Research", "Other"]);
  const animal = model.tables.find((t) => t.name === "Animal");
  assert.equal(animal.label, "Animal");
  assert.deepEqual(animal.fields.map((f) => [f.name, f.kind, f.link]), [["ID", "ID", ""], ["species", "species", "Species"], ["location", "place on the map", ""]]);
  assert.equal(model.tables.find((t) => t.name === "Gadget").group, 6);
  assert.equal(model.tables.find((t) => t.name === "Species").fields[1].description, "The Latin binomen.");
  const pairs = model.links.map((l) => `${l.from}>${l.to}${l.many ? "*" : ""}`).sort();
  assert.deepEqual(pairs, ["Animal>Species", "BorneSensorDeployment>Animal", "BorneSensorDeployment>BorneSensorReading*", "BorneSensorReading>User", "Gadget>User"]);
});

test("circleGrid covers the whole box the way WildlifeNL measures a radius", () => {
  // WildlifeNL takes 10 km as 0.1 degree in every direction, wherever on earth the point is
  const radius = 10000;
  const reach = 0.1;
  for (const box of [
    { south: 52.0, west: 5.0, north: 52.5, east: 6.0 },
    { south: -0.3, west: 10.0, north: 0.3, east: 10.8 },
  ]) {
    const centres = circleGrid(box, radius);
    assert.ok(centres.length > 10 && centres.length < 60, String(centres.length));
    for (let lat = box.south; lat <= box.north; lat += 0.01) {
      for (let lng = box.west; lng <= box.east; lng += 0.01) {
        const nearest = Math.min(...centres.map((c) => Math.hypot(c.lat - lat, c.lng - lng)));
        assert.ok(nearest <= reach, `(${lat}, ${lng}) is ${nearest.toFixed(3)} degrees from a centre`);
      }
    }
  }
  assert.equal(circleGrid({ south: 52, west: 5, north: 52.001, east: 5.001 }, radius).length >= 1, true);
});

test("circleGrid gives two boxes that overlap the same centres", () => {
  const keys = (box) => new Set(circleGrid(box, 10000).map((centre) => centre.key));
  const view = keys({ south: 52.0, west: 5.0, north: 52.5, east: 6.0 });
  const moved = keys({ south: 52.1, west: 5.2, north: 52.6, east: 6.2 });
  assert.ok([...view].filter((key) => moved.has(key)).length > view.size / 2);
  assert.equal(new Set(view).size, circleGrid({ south: 52.0, west: 5.0, north: 52.5, east: 6.0 }, 10000).length);
});

test("netherlandsGrid reaches every corner of the country and leaves out the sea", () => {
  const centres = netherlandsGrid(10000);
  assert.ok(centres.length > 150 && centres.length < 400, String(centres.length));
  const places = { Vaals: [50.77, 6.02], Cadzand: [51.37, 3.39], Hulst: [51.28, 4.05], Texel: [53.1, 4.8], Schiermonnikoog: [53.49, 6.2], "Bad Nieuweschans": [53.18, 7.21], Denekamp: [52.38, 7.01], Winterswijk: [51.97, 6.72], Venlo: [51.37, 6.17], "Baarle-Nassau": [51.44, 4.93], Utrecht: [52.09, 5.12] };
  for (const [name, [lat, lng]] of Object.entries(places)) assert.ok(centres.some((c) => Math.hypot(c.lat - lat, c.lng - lng) <= 0.1), name);
  assert.equal(centres.some((c) => Math.hypot(c.lat - 53.0, c.lng - 3.4) <= 0.1), false); // the North Sea
});

test("coverPlaces needs one search for places close together", () => {
  const haarlem = { lat: 52.39, lng: 4.59 };
  const near = { lat: 52.4, lng: 4.6 };
  const utrecht = { lat: 52.09, lng: 5.12 };
  assert.deepEqual(coverPlaces([haarlem, near, utrecht], 9000), [haarlem, utrecht]);
  assert.deepEqual(coverPlaces([], 9000), []);
  // 0.095 degree to the east is under 7 km over the ground at this latitude, yet a search of
  // 9 km, which WildlifeNL takes as 0.09 degree, does not reach it
  assert.equal(coverPlaces([haarlem, { lat: 52.39, lng: 4.685 }], 9000).length, 2);
});

test("sensorOfAnimal picks the deployment that is still on", () => {
  const ended = { sensorID: "OLD", start: "2026-01-01T00:00:00Z", end: "2026-06-01T00:00:00Z" };
  const open = { sensorID: "NOW", start: "2026-06-01T00:00:00Z", end: null };
  const later = { sensorID: "LATER", start: "2026-09-01T00:00:00Z", end: "2026-10-01T00:00:00Z" };
  assert.equal(sensorOfAnimal({ borneSensorDeployments: [ended, open, later] }).sensorID, "NOW");
  assert.equal(sensorOfAnimal({ borneSensorDeployments: [ended, later] }).sensorID, "LATER");
  assert.equal(sensorOfAnimal({ borneSensorDeployments: [] }), null);
  assert.equal(sensorOfAnimal({ borneSensorDeployments: null }), null);
  assert.equal(sensorOfAnimal({}), null);
});

test("webLink lets only http and https addresses through", () => {
  assert.equal(webLink(" https://connect.example.org/cameras/12 "), "https://connect.example.org/cameras/12");
  assert.equal(webLink("http://example.org"), "http://example.org");
  assert.equal(webLink("javascript:alert(1)"), "");
  assert.equal(webLink("data:text/html,x"), "");
  assert.equal(webLink("https://a b"), "");
  assert.equal(webLink(null), "");
});

// ---------------------------------------------------------------------------------------------
// Writing

const WRITE_API = {
  security: [{ auth: [] }],
  paths: {
    "/auth/": { post: { summary: "Authenticate", security: [{ "": [] }] } },
    "/zone/": { post: { summary: "Add Zone", security: [{ auth: ["land-user", "wildlife-manager"] }], requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/ZoneRecord" } } } } } },
    "/answer/{id}": { delete: { summary: "Delete Answer", security: [{ auth: [] }] }, parameters: [] },
    "/species/": { get: { summary: "Get All Species" } },
  },
  components: {
    schemas: {
      Point: { properties: { latitude: { type: "number" }, longitude: { type: "number" } } },
      Info: { required: ["sex"], properties: { sex: { type: "string", enum: ["unknown", "female"] } } },
      ZoneRecord: {
        required: ["ID", "name", "definition", "hardware", "advice"],
        properties: {
          $schema: { type: "string" },
          ID: { type: "string", format: "uuid", readOnly: true },
          name: { type: "string", minLength: 2, description: "The name." },
          definition: { type: ["array", "null"], items: { $ref: "#/components/schemas/Point" } },
          place: { $ref: "#/components/schemas/Point" },
          start: { type: "string", format: "date-time" },
          count: { type: "integer", minimum: 1, maximum: 5 },
          notes: { type: "string" },
          advice: { type: "string" },
          agreed: { type: "boolean" },
          hardware: { type: ["string", "null"], pattern: "^[0-9A-F]{2}$" },
          speciesID: { type: "string", format: "uuid" },
          report: { $ref: "#/components/schemas/Info" },
          animals: { type: ["array", "null"], items: { $ref: "#/components/schemas/Info" } },
        },
      },
    },
  },
};

test("apiOperations reads the roles and the body of every call", () => {
  const calls = apiOperations(WRITE_API);
  assert.equal(calls.length, 4);
  const byKey = Object.fromEntries(calls.map((call) => [`${call.method} ${call.path}`, call]));
  assert.deepEqual(byKey["POST /zone/"].roles, ["land-user", "wildlife-manager"]);
  assert.equal(byKey["POST /zone/"].body, "ZoneRecord");
  assert.equal(byKey["POST /zone/"].open, false);
  assert.deepEqual(byKey["DELETE /answer/{id}"].roles, []);
  assert.equal(byKey["DELETE /answer/{id}"].body, "");
  assert.equal(byKey["POST /auth/"].open, true);
  // a call without its own rule follows the rule of the whole API
  assert.equal(byKey["GET /species/"].open, false);
});

test("operationLabel uses the words of the app", () => {
  assert.equal(operationLabel("Add BorneSensorDeployment"), "Add sensor deployment");
  assert.equal(operationLabel("Update Interaction Type"), "Update report type");
  assert.equal(operationLabel("Add Interaction"), "Add report");
  assert.equal(operationLabel("Add New LivingLab"), "Add living lab");
  assert.equal(operationLabel("Add a Role to a User"), "Add a role to a user");
});

test("formFields describes a schema and leaves out what the API sets", () => {
  const fields = formFields(WRITE_API, "ZoneRecord");
  const kinds = Object.fromEntries(fields.map((field) => [field.name, field.kind]));
  assert.deepEqual(kinds, { name: "text", definition: "outline", place: "point", start: "moment", count: "integer", notes: "longtext", advice: "longtext", agreed: "yesno", hardware: "text", speciesID: "text", report: "group", animals: "list" });
  const name = fields.find((field) => field.name === "name");
  assert.deepEqual([name.label, name.required, name.minLength, name.description], ["Name", true, 2, "The name."]);
  assert.equal(fields.find((field) => field.name === "hardware").nullable, true);
  assert.deepEqual(fields.find((field) => field.name === "report").fields.map((field) => [field.name, field.kind, field.options]), [["sex", "choice", ["unknown", "female"]]]);
  assert.deepEqual(formFields(WRITE_API, "Missing"), []);
});

test("formBody turns what a form holds into the body of a call", () => {
  const fields = formFields(WRITE_API, "ZoneRecord");
  const body = formBody(fields, {
    name: " Veluwe ",
    definition: [{ latitude: 52, longitude: 5 }, { latitude: "52.1", longitude: "5.1" }],
    place: { latitude: "52.2", longitude: "5.2" },
    start: "2026-11-21T10:00:00Z",
    count: "3",
    notes: "",
    agreed: false,
    hardware: "",
    speciesID: "",
    report: null,
    animals: [{ sex: "female" }],
  });
  assert.deepEqual(body, {
    name: "Veluwe",
    definition: [{ latitude: 52, longitude: 5 }, { latitude: 52.1, longitude: 5.1 }],
    place: { latitude: 52.2, longitude: 5.2 },
    start: "2026-11-21T10:00:00.000Z",
    count: 3,
    advice: "",
    agreed: false,
    hardware: null,
    animals: [{ sex: "female" }],
  });
});

test("formBody says which field is missing or wrong", () => {
  const fields = formFields(WRITE_API, "ZoneRecord");
  const good = { name: "Veluwe", definition: [{ latitude: 52, longitude: 5 }] };
  assert.throws(() => formBody(fields, { ...good, name: "" }), /Name is needed/);
  assert.throws(() => formBody(fields, { ...good, definition: [] }), /Definition is needed/);
  assert.throws(() => formBody(fields, { ...good, place: { latitude: "52", longitude: "" } }), /Place needs a latitude and a longitude/);
  assert.throws(() => formBody(fields, { ...good, count: "1.5" }), /Count must be a whole number/);
  assert.throws(() => formBody(fields, { ...good, animals: [{ sex: "" }] }), /Sex is needed/);
});

test("formValues reads a record the way the form of its call needs it", () => {
  const fields = formFields(WRITE_API, "ZoneRecord");
  const values = formValues(fields, { ID: "z1", name: "Veluwe", species: { ID: "s1", name: "Canis lupus" }, report: { sex: "female", other: 1 }, animals: [{ sex: "unknown" }], definition: [{ latitude: 52, longitude: 5 }] });
  assert.deepEqual(values, { name: "Veluwe", speciesID: "s1", report: { sex: "female" }, animals: [{ sex: "unknown" }], definition: [{ latitude: 52, longitude: 5 }] });
  assert.deepEqual(formValues(fields, null), {});
});

test("localInput gives the moment in the time of the device", () => {
  const text = localInput("2026-11-21T10:00:00Z");
  assert.match(text, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.equal(new Date(text).toISOString(), "2026-11-21T10:00:00.000Z");
  assert.equal(localInput(""), "");
});

// ---------------------------------------------------------------------------------------------
// Answering a questionnaire

const QUESTIONS = [
  { ID: "q3", index: 3, text: "Third", answers: [] },
  { ID: "q1", index: 1, text: "First", answers: [{ ID: "a2", index: 2, text: "No", nextQuestionID: "q3" }, { ID: "a1", index: 1, text: "Yes" }, { ID: "a3", index: 3, text: "Back", nextQuestionID: "q1" }] },
  { ID: "q2", index: 2, text: "Second", answers: [{ ID: "b1", index: 1, text: "One" }] },
  { ID: "q4", index: 4, text: "Fourth", answers: [] },
];

test("questionOrder sorts by index and leaves the list as it was", () => {
  assert.deepEqual(questionOrder(QUESTIONS).map((q) => q.ID), ["q1", "q2", "q3", "q4"]);
  assert.equal(QUESTIONS[0].ID, "q3");
  assert.deepEqual(questionOrder(null), []);
});

test("openQuestion walks the questions in order", () => {
  assert.equal(openQuestion(QUESTIONS, {}).ID, "q1");
  assert.equal(openQuestion(QUESTIONS, { q1: ["a1"] }).ID, "q2");
  assert.equal(openQuestion(QUESTIONS, { q1: ["a1"], q2: ["b1"] }).ID, "q3");
  assert.equal(openQuestion(QUESTIONS, { q1: ["a1"], q2: ["b1"], q3: [], q4: [] }), null);
  assert.equal(openQuestion([], {}), null);
});

test("openQuestion follows a jump to a later question and no jump back", () => {
  // "No" skips the second question
  assert.equal(openQuestion(QUESTIONS, { q1: ["a2"] }).ID, "q3");
  assert.equal(openQuestion(QUESTIONS, { q1: ["a2"], q3: [] }).ID, "q4");
  // "Back" points at the question itself, which would never end
  assert.equal(openQuestion(QUESTIONS, { q1: ["a3"] }).ID, "q2");
  // of several picked options the first in order with a jump decides
  assert.equal(openQuestion(QUESTIONS, { q1: ["a3", "a2", "a1"] }).ID, "q3");
});

test("answeredOf reads what was answered for one report", () => {
  const responses = [
    { interactionID: "r1", questionID: "q1", answerID: "a1" },
    { interaction: { ID: "r1" }, question: { ID: "q1" }, answer: { ID: "a2" } },
    { interactionID: "r1", questionID: "q3", text: "open" },
    { interactionID: "r2", questionID: "q2", answerID: "b1" },
  ];
  assert.deepEqual(answeredOf(responses, "r1"), { q1: ["a1", "a2"], q3: [] });
  assert.deepEqual(answeredOf(null, "r1"), {});
});

test("responseBodies sends one response per picked answer, the text with the first", () => {
  const question = { ID: "q1" };
  assert.deepEqual(responseBodies(question, "r1", ["a1"], ""), [{ interactionID: "r1", questionID: "q1", answerID: "a1" }]);
  assert.deepEqual(responseBodies(question, "r1", ["a1", "a2"], " because "), [
    { interactionID: "r1", questionID: "q1", answerID: "a1", text: "because" },
    { interactionID: "r1", questionID: "q1", answerID: "a2" },
  ]);
  assert.deepEqual(responseBodies(question, "r1", [], "open"), [{ interactionID: "r1", questionID: "q1", text: "open" }]);
  assert.throws(() => responseBodies(question, "r1", [], "  "), /Give an answer/);
});

test("formBody takes several ticked choices", () => {
  const fields = [{ name: "picked", label: "Which?", kind: "ticks", required: true }];
  assert.deepEqual(formBody(fields, { picked: ["a", "b"] }), { picked: ["a", "b"] });
  assert.throws(() => formBody(fields, { picked: [] }), /Which\? is needed/);
});

// ---------------------------------------------------------------------------------------------
// Research

test("experimentStatus goes from upcoming to live to completed", () => {
  const experiment = { start: "2026-11-21T10:00:00Z", end: "2026-11-22T10:00:00Z" };
  assert.equal(experimentStatus(experiment, T0 - 1), "upcoming");
  assert.equal(experimentStatus(experiment, T0), "live");
  assert.equal(experimentStatus(experiment, T0 + 24 * 3600 * 1000 - 1), "live");
  assert.equal(experimentStatus(experiment, T0 + 24 * 3600 * 1000), "completed");
  // without an end it stays live
  assert.equal(experimentStatus({ start: "2026-11-21T10:00:00Z" }, T0 + 1e12), "live");
  assert.equal(experimentStatus({ start: "2026-11-21T10:00:00Z", end: null }, T0 + 1e12), "live");
});

test("whyLocked names the owner, then the state", () => {
  const mine = { start: "2026-11-21T10:00:00Z", end: "2026-11-22T10:00:00Z", user: { ID: "me", name: "Me" } };
  assert.equal(whyLocked(mine, "me", T0 - 1), "");
  assert.match(whyLocked(mine, "me", T0), /is live/);
  assert.match(whyLocked(mine, "me", T0 + 1e10), /has ended/);
  assert.match(whyLocked({ ...mine, user: { ID: "other", name: "Ada" } }, "me", T0 - 1), /belongs to Ada/);
  // a record that does not say whose it is, is judged by its state alone
  assert.equal(whyLocked({ start: mine.start }, "me", T0 - 1), "");
});

test("readiness lists what an experiment still misses", () => {
  assert.equal(readiness([], []).length, 1);
  assert.deepEqual(readiness([], [{ ID: "m1" }]), []);
  const full = { name: "Sightings", questions: [{ index: 1, answers: [{ ID: "a" }] }, { index: 2, answers: [], allowOpenResponse: true }] };
  assert.deepEqual(readiness([full], []), []);
  assert.match(readiness([{ name: "Empty", questions: null }], [])[0], /"Empty" has no questions/);
  assert.match(readiness([{ name: "Half", questions: [{ index: 3, answers: [], allowOpenResponse: false }] }], [])[0], /Question 3 of "Half"/);
});

test("copyBodies keeps the order and the jumps inside the questionnaire", () => {
  const copy = copyBodies({ questions: QUESTIONS });
  assert.deepEqual(copy.questions.map((q) => [q.from, q.body.index]), [["q1", 1], ["q2", 2], ["q3", 3], ["q4", 4]]);
  assert.deepEqual(copy.questions[0].body, { text: "First", description: "", index: 1, allowMultipleResponse: false, allowOpenResponse: false });
  assert.deepEqual(copy.answers, [
    { of: "q1", next: null, body: { text: "Yes", index: 1 } },
    { of: "q1", next: "q3", body: { text: "No", index: 2 } },
    { of: "q1", next: "q1", body: { text: "Back", index: 3 } },
    { of: "q2", next: null, body: { text: "One", index: 1 } },
  ]);
  // a jump to a question of another questionnaire does not come along
  assert.equal(copyBodies({ questions: [{ ID: "x", index: 1, text: "Only", answers: [{ ID: "y", index: 1, text: "Out", nextQuestionID: "elsewhere" }] }] }).answers[0].next, null);
  assert.deepEqual(copyBodies({ questions: null }), { questions: [], answers: [] });
});


test("mergeReadings adds what is new and keeps each reading once", () => {
  const r = (minutes, extra = {}) => ({ sensorID: "A1", timestamp: new Date(T0 + minutes * 60000).toISOString(), ...extra });
  const older = [r(3), r(2), r(1)];
  assert.equal(mergeReadings(older, [r(3), r(2)], false), older, "nothing new keeps the same list");
  assert.deepEqual(mergeReadings(older, [r(5), r(4), r(3)], false), [r(5), r(4), r(3), r(2), r(1)]);
  // a reading that arrived late, with a moment inside the window that was loaded
  assert.deepEqual(mergeReadings(older, [r(4), r(3), r(2.5, { late: true }), r(2)], false), [r(4), r(3), r(2.5, { late: true }), r(2), r(1)]);
});

test("mergeReadings asks for everything when the new part leaves a gap", () => {
  const r = (minutes) => ({ timestamp: new Date(T0 + minutes * 60000).toISOString() });
  assert.equal(mergeReadings([r(2), r(1)], [r(9), r(8)], false), null);
  assert.equal(mergeReadings([], [r(9)], false), null, "no readings before and only part of the answer now");
  assert.deepEqual(mergeReadings([r(2), r(1)], [r(9), r(8)], true), [r(9), r(8)], "a complete answer is everything");
  assert.deepEqual(mergeReadings([], [], true), []);
});

test("countdownText says when the next refresh comes", () => {
  assert.equal(countdownText(0), "now");
  assert.equal(countdownText(-5000), "now");
  assert.equal(countdownText(44200), "in 45 seconds");
  assert.equal(countdownText(120000), "in 2 minutes");
});
