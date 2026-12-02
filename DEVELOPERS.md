# Developers

How the app is built and why. Read [CONVENTIONS.md](CONVENTIONS.md) first.

## Principles

- **No build step.** GitHub Pages serves the repository as it is. There is no framework, no bundler and no `node_modules`. The JavaScript is standard ES modules that the browser loads directly.
- **Two libraries.** MapLibre GL JS draws the maps and Apache ECharts the charts, the same two as in Protect. Both come from a CDN at a pinned version with an integrity hash. Everything else is the web platform.
- **The look of Protect.** The colour tokens in `assets/app.css` are the same as in `services/frontend/src/index.css` of Smart Parks Protect, and the components (card, button variants, callout, sidebar, sign-in card over a photograph) follow its shadcn/ui components. Rules use the tokens, never a hex value.
- **Nothing leaves the browser except API calls.** No analytics, no backend, no cookies.

## Files

```
index.html               The whole page: sign-in and a section per page
VERSION                  The version, shown on the Account page
assets/app.css           Design tokens and all styling
assets/img/              Logo, favicon and sign-in photographs (from Smart Parks Protect)
assets/img/icons/        Marker icons per species (EarthRanger's, as used in Protect)
assets/js/theme.js       Sets the theme before the first paint
assets/js/lib.js         Pure functions: times, tracks, metrics, buckets, CSV. No DOM, no network
assets/js/api.js         WildlifeNlClient
assets/js/session.js     The signed-in account: token storage, roles, sign out
assets/js/store.js       The sensors and their readings, fetched once and kept in memory
assets/js/detections.js  Detections and reports: searching an area, remembered places
assets/js/people.js      People on the move: tracking readings, contacts, sent messages, alarms
assets/js/records.js     Every other kind of record: where it is read and what it links to
assets/js/rights.js      The API's own description, read once: its calls and the roles they ask for
assets/js/writes.js      What a person can change: the actions per kind of record
assets/js/form.js        The dialog with the form of a change, or the question to confirm one
assets/js/answering.js   Asking the questions of the questionnaire that belongs to a report
assets/js/research.js    What a researcher does in more than one call: delete with what hangs under, copy
assets/js/sharing.js     Sending the own position while the person has switched that on
assets/js/refresh.js     The automatic refresh: the countdown, the line under the top bar, the setting
assets/js/ui.js          Building blocks: elements, callouts, tiles, DataTable, MultiPicker
assets/js/map.js         MapView (a page's small map) and LiveMap (the live map)
assets/js/chart.js       LineChart on ECharts, loaded on first use
assets/js/app.js         Sign-in, the frame (top bar, folding navigation, search) and the router
assets/js/pages/*.js     One module per page: map (with map-layers), sensors (the Animals and Sensors
                         lists), sensor (the animal page and the sensor page), explore, detections,
                         records (every other list and record), research (the cards of an
                         experiment and a questionnaire), database, about, account
tests/lib.test.js        Unit tests for lib.js
.nojekyll                Tells GitHub Pages to serve the files untouched
```

Rule of thumb: logic that can be wrong in a subtle way goes in `lib.js` with a test. A page module reads inputs, asks `store.js` for data and draws.

## Pages and addresses

The address after `#` chooses the page: `#/map`, `#/animals`, `#/animals/{animal id}`, `#/sensors`, `#/sensors/{sensor id}`, `#/explore`, `#/detections`, `#/data/{kind}`, `#/data/{kind}/{id}`, `#/database`, `#/about`, `#/account`. `parseHash` and `buildHash` in `lib.js` read and write it. `app.js` shows the matching section and calls the page module's `show(route)`; on sign out it calls every module's `reset()`.

- `#/map?animal={id}&track=1` selects an animal and draws its track; `?sensor=`, `?detector=`, `?report=`, `?area=`, `?at=lat,lng` and `?layers={tab}` work the same way. The page then cleans the address.
- `#/explore?sensors=a,b&metrics=temperature,speed&range=168&bucket=1h` is the whole state of the data explorer, so a link reproduces a view.

## Automatic refresh

The API pushes nothing, so `refresh.js` reads the page on screen again every so often. A page module that shows data exports `refresh()`; `route()` in `app.js` hands it to `refreshPage`, and a page without one (About, Account, Database) hides the line. A timer looks every second how far the countdown is and moves the line (`#refreshBar`, a `scaleX` with a one second transition). When it is due it waits for `refresh()` to finish before the next countdown starts, so a slow server never gets two at once.

- **When.** Every 60 seconds by default; the choice is kept under `wnl-refresh` in seconds, `0` is off (`REFRESH_CHOICES`). The countdown waits while the page is in the background, while a `<dialog>` is open (a form must not change under the person) and while a search of an area runs (`detections.busy`), which already uses most of the request limit. Back on screen after it was due, the refresh comes at once.
- **Readings cost kilobytes.** `refreshSensors` in `store.js` lists the sensors again and then, one sensor every 600 ms, reads the newest part of the readings of each sensor whose readings are in memory (`recentReadings`). `mergeReadings` in `lib.js` adds what is new to all readings loaded before, so a sensor of megabytes is not read again. Only when more came in than the newest part holds does it read everything. While the list is read again, the sensors in memory stay, and a refusal of the deployments keeps the animals that were listed.
- **Detections.** `refreshDetections` asks the known places again and adds what is new, without clearing the map first. A period that ended today moves its end along with the day. After that the circles in the view of the live map are asked again where their answer is over ten minutes old, and the Netherlands when the last look through is over six hours old.
- **Nothing jumps.** A table refreshed with `setRows(rows, {keep: true})` keeps the sorting and the rows shown, a map is not fitted again, and a chart of the same metric takes the new data in place (`LineChart` keeps its zoom). A record page draws the record anew only when it changed; else it reads the lists under it again. A kind marked `people` in `TYPES` reads `people.js` again first. The live map keeps what is picked, the tracks and the view, and reads its layers one after the other.
- **Errors.** A page shows a problem in its own callout. What fails outside that is a toast, once per problem, not every minute.

## Frame

The frame follows `AppLayout.tsx` of Protect. The top bar is on every screen: the logo with the product name, the search, the server (shown when it is not the live one) and the theme switch. The navigation column folds to a narrow rail with one button; the choice is kept under `wnl-sidebar`. Below 1024 px the column is a drawer that the menu button opens.

The search is a native `<dialog>`. It lists the pages and the sensors of `store.js` and filters as you type; Ctrl K or Cmd K opens it.

The name of the app is `APP_NAME` in `api.js`. WildlifeNL also uses it in the login email and to tell tokens apart: one token per email address and app name. Renaming the app therefore gives people a new token at their next sign-in; a stored session keeps working.

## Database page

`databaseModel` in `lib.js` reads the API's OpenAPI document (`GET /openapi.json`) and returns the tables, their fields in plain words (`fieldKind`) and the links between them. A link is a field that refers to another table, or an `...ID` field named after one. Inputs (`...Record`, `...InputBody`), errors and small values inside a table (`Point`, `Accelero`) are left out.

`DATA_GROUPS` in `lib.js` holds the one thing the API cannot tell: which subject a table belongs to, its name in plain words and one line of explanation. A table the API adds later shows up under "Other" with its own name until someone adds it there.

`pages/database.js` draws the model as SVG: a column per subject, a box per table, a curve per link. A click on a box highlights its links and lists its fields.

## Animals and sensors

A sensor deployment in WildlifeNL ties a sensor to an animal, the way Protect ties a device to an entity. The app follows Protect: the animal is the object people see, the sensor the technical source. In the code the sensor stays the key, because the readings hang under the sensor ID: `store.js` holds sensors, each with its `animal` when it is on one, and `sensorByAnimal` goes from an animal to its sensor.

- The Animals list and the Sensors list are one module (`pages/sensors.js`) with two descriptions in `LISTS`.
- The animal page and the sensor page are one module (`pages/sensor.js`): the same facts, track, charts and readings, led by the animal or by the sensor, with a button to the other side.
- On the live map the Animals tab holds the animals and the Sensors tab every sensor. A sensor on an animal is `off` there: it is drawn as a sensor only once it is ticked or picked, because its animal is on the map already. The map draws both in one clustered layer and tells them apart by the first letter of the item ID (`a:` or `s:`).

## People

`people.js` reads what WildlifeNL knows about people on the move: tracking readings (where the recreation app recorded someone), contacts (a phone near an animal's sensor), conveyances (the messages and alarms shown to someone) and alarms. Every account may read its own (`.../me/`); a researcher gets those of every experiment (`.../experiment/{id}`), and an administrator or researcher all alarms. A part that is refused leaves the rest standing. Names come from the records that name a person, then from `GET /user/{id}` for the ones still unknown.

On the live map people are a layer with a track per person, in the same track colours as the animals (a track key is a sensor ID, or `p:` and a user ID). Contacts and alarms join the reports in the Events tab; an event ID starts with `r:`, `c:` or `l:`. An alarm is placed at what caused it, else in the middle of its zone (`alarmPlace`).

## Location sharing

`sharing.js` sends the position of the device with `POST /tracking-reading/`, the call the phone apps make. The person switches it on at the Account page; the choice is kept under `wnl-share-location` as the server and the user ID, so it only counts for that account. A timer looks every minute whether sharing is on, the page is on screen and the last position is 10 minutes old (`EVERY_MS`), and then asks the browser for a position. A browser gives none to a page in the background, so there is no way to share with the app closed. A refused position switches sharing off with the reason.

The API answers with what is near that position: the animals, detections and reports within about 250 metres and 48 hours, and a conveyance when a running experiment has a message for the place. The detections and reports go to `detections.js` (`addFinds`), the position to the own track in `people.js` (`addOwnReading`), and the message is shown as a notice. The animals come without their sensor, so they cannot become animals of `store.js`; the live map shows them as events with an ID that starts with `n:`.

What is near is only added for a kind the roles of the account do not read anyway (`unlessRead`): the animals without `SCOPES.animalsNear`, the detections without `SCOPES.detections`, the reports without `SCOPES.reports`. A manager who reads the animals has them on the map as animals, and the same ones again as "near you" would be double.

Facts from the API's source: it refuses a timestamp that is not in its past, so the app sends the moment of a second ago; it keeps every position and overwrites the last known location of the user; and it does not look whether a message was sent before, so a person who stays near an animal can get the same message every 10 minutes.

The app has no Bluetooth. The phone apps start a contact (`POST /contact/`) when they hear a collar. A web page cannot scan for devices without a browser flag, a collar only advertises the last three bytes of its address where the API wants six, and connecting to a collar to ask for it is ruled out on purpose.

## Other records

`records.js` describes every kind of record that has no page of its own (`TYPES`): where its list and a single record are read, which roles that needs, the columns of its list and the lists that hang under one record. `pages/records.js` draws a list page and a record page for all of them from the data itself.

Links come from two places. `FIELD_TYPES` says which kind of record a field holds by the field's name (`species`, `user`, `zone`, `questionnaire` and so on), and `linkOf` turns such a value into a link; it also knows that a `sensorID` leads to a sensor page, an animal to an animal page and a `deploymentID` to the detections of that detector. Every record that passes by is kept in memory (`keep`), so a record page can show what was seen of it elsewhere when the account may not read it directly.

To add a kind of record: add it to `TYPES`, add the field names that point at it to `FIELD_TYPES`, and add it to `DATA_GROUPS` in `lib.js` so the Database page names it.

A kind with a `mine` path also has a list of the account's own records at `#/data/{kind}?mine=1`, read from that path: My reports, My alarms, My messages and My experiments. A kind marked `own` only ever holds the account's own (zones, answers), so its list is named "My ..." without a second address.

## Navigation

The navigation in `index.html` has a section per audience: Monitor, Mine, Research, Analyze, Admin and Reference. One rule decides who sees an entry: it shows when the account has one of the roles under `data-needs` and none of those under `data-not`. Both name a key of `SCOPES` in `api.js`; an entry without either is for every account. `drawAccount` in `app.js` applies the rule and leaves out a section without entries. A page that sits in two sections (Species under Admin and under Reference, the people under Admin and under Monitor) is shown in one of them through `data-not`.

The search lists the entries the account sees, so it needs no list of its own.

## Changing things

The app reads the roles for a write call, and the fields the call takes, from the OpenAPI document of the server it is signed in to (`GET /openapi.json`). Nothing about a write call is copied into the code except which ones the app offers and where.

- `rights.js` fetches the document once per session (`loadApi`, which the Database page shares) and keeps the calls by method and path. `apiOperations` in `lib.js` reads per call the roles (`security`), whether it needs a token and the schema of its body.
- `writes.js` holds `ACTIONS`: per kind of record the buttons, each one call (`["POST", "/zone/"]`), above the list or on the page of a record. A button is drawn when the server has the call, the account has one of its roles and `show(record)` agrees. `drawActions(target, kind, where, record, after)` is all a page calls.
- `formFields` in `lib.js` turns the schema of a body into fields: it skips what is `readOnly`, and names a kind per field (text, number, moment, choice, place, outline, details, list of details). `formValues` fills a form from a record (`speciesID` from `species.ID`, the way the API returns what it takes) and `formBody` turns the form back into the body. Both have tests.
- `form.js` draws the fields in a native `<dialog>`. The browser checks what is needed, the shortest length, the pattern and the bounds; `formBody` checks the rest. A field named after a kind of record (`REFERS` in `writes.js`) is a list to pick from. A place is two numbers or a click on the map of the dialog; an outline is drawn there corner by corner. Optional details are shown by a rule of the action (`when`) or ticked by the person.
- An error of the API is shown in the dialog, which stays open with what was typed.
- An action with `run(record)` does everything itself in place of one form and one call; its `call` only says which call decides who may. "Answer the questions" is one.
- After a change `runAction` drops what `records.js` remembered of the record (`forget`), keeps the answer when it is the record itself (`remember`), and the page reads again.

### Research

An experiment is upcoming, live or completed (`experimentStatus` in `lib.js`). The rule for every button under an experiment is `editable` in `writes.js`: the experiment is the account's own and has not started, which `whyLocked` puts into a sentence for the page. A questionnaire and a message name their experiment and its owner; a question and an answer option do not, so they get their buttons on the page of their questionnaire, where `pages/research.js` draws them with the experiment added to the record. That module also draws the card of an experiment: its state, and while it is upcoming what it misses (`readiness`).

`research.js` holds what takes more than one call. The API deletes nothing under a record and refuses a delete while something points at it, so `deleteExperiment` removes the messages first (a message can point at an answer option), then per questionnaire the answer options (one can jump to a question), the questions and the questionnaire. `copyQuestionnaire` makes the questions first and then the answer options, so a jump can point at the new question (`copyBodies` in `lib.js`); when a call fails it removes what it made. More than 60 calls in a row are spaced 600 ms apart, under the limit of 120 requests a minute.

An action reaches these through `send(record, body)`, and says what goes with a delete through a `text` that is a function. A `when` rule on a single field shows it when the rule holds and then makes it needed; the form of a message uses that per trigger. `choices` that an action names are all a field offers, also when there are none.

The lists under an experiment are its exports: each has the tools of a table. A list is left out when the server does not have its call (`call` on a relation), which is the case for three of them on the live server.

Facts from the API's source that shaped the actions:

- The calls that delete an answer option, a question, a questionnaire, a message or an experiment name no role. For an experiment the API checks the owner and the start; for the other four its check does not look at the record that is deleted, so the app is the guard there: it asks for `researcher` (`needs`) and only offers the button on the account's own experiment before it starts.
- An experiment, and what hangs under it, can only be changed before it starts. A message with the trigger `alarm` needs a species. Ending an experiment that has not started is refused.
- Questions that share an `index` are meant to be asked in a random order; `answering.js` mixes them once per person.
- A new sensor deployment ends every earlier deployment of that sensor at the new start.
- `PUT /profile/me/` replaces the whole profile, also the token for notifications the phone app stored (`firebaseCloudMessagingToken`). The form does not show that field and sends it back as it was (`hide`).
- A zone and a living lab need an outline of three or more points. A deactivated zone cannot be switched on again.
- A report of type 1, 2 or 3 needs the details of a sighting, damage or a collision.

### Answering a questionnaire

`POST /interaction/` answers with the report and, when a running experiment has a questionnaire for that kind of report and place, with that questionnaire, its questions and their answer options. `answering.js` asks them through the dialog of `form.js`, one form per question, and sends one `POST /response/` per picked answer option. The rules are pure functions in `lib.js`:

- `openQuestion(questions, answered)` gives the next question: the questions go by `index`, and a picked answer option with a `nextQuestionID` jumps to that question when it comes later. A jump back is not followed, so a questionnaire always ends. Of several picked options the first in order with a jump decides.
- `answeredOf(responses, interactionID)` reads what was answered from `GET /responses/me/`. That is why stopping halfway needs no draft: the next time, the first question without a response is asked.
- `responseBodies` puts a typed text with the first picked option, because the API only takes a text on its own for a question with at most one answer option.

A format of an open answer (`openResponseFormat`) is the `pattern` of the input; the API checks it again and its refusal shows in the dialog. A message the API returns with a response (a conveyance) is shown as a notice.

The reports an account made itself (`GET /interactions/me/`) join the reports found on the map in `detections.js` (`loadOwnReports`), so they are on the live map for every account.

To offer another call: add an action to `ACTIONS`. To check by hand, sign in on the test server. Not offered on purpose: the calls of machines and phone apps (readings, detections, tracking readings, contacts, responses) and deleting the own profile.

## Sensors and readings

`store.js` is the one place that knows which sensors exist. A sensor comes from one of three sources:

- `GET /borne-sensor-deployment/me/active/` (API `20261123`, now on the test server) or `GET /borne-sensor-deployment/active/` (earlier versions, still on live), which only herd managers may call. `activeDeployments` in `api.js` tries the new path first and keeps the one that answers. The new path lists the deployments of the account that asks, so `listsAllSensors` in `store.js` is then false: a herd manager's search of an area also asks `GET /animals/`, as for the accounts that cannot list deployments, and the empty lists say why. A deployment has an `ID` and a `user` since that version; the sensor keeps them as `deployment` and `deployedBy`, and the action "Take the sensor off" in `writes.js` sends that ID to `PUT /borne-sensor-deployment/end`.
- The animals a search of the live map found (`addFound`), for an area manager or wildlife manager. `GET /animals/` answers with the animals whose last position is inside a circle and a period, each with its deployments; `sensorOfAnimal` in `lib.js` picks the sensor it carries. They are kept under `wnl-found-animals:{server}:{user}` without their readings.
- The IDs the user added, kept under `wnl-sensors`. Only for an account that may read readings: an added sensor has nothing else to show.

Only `herd-manager` may read the readings of a sensor (`SCOPES.readings`, since API `20261122`). `canReadReadings` in `store.js` is the one check: without it `loadReadings` and `loadRecent` refuse before a request is made, and the pages leave out tracks, charts, the readings table, the data explorer and the Sensors tab of the live map. An animal then shows the location and `locationTimestamp` that `GET /animals/` returned when the search found it.

An animal is known by its `identifier`, which was `name` before API `20261122`. Found animals stored under the old field are read with it moved over (`foundDeployments`).

From there every page treats them alike. `loadSensors()` and `loadReadings(id)` fetch once and keep the result in memory until `force` or sign out; all pages share that cache, so opening a sensor page after the map costs no request.

The API has no "latest reading" call, no limit and no time filter: one request returns every reading of a sensor, uncompressed. On the test server a simulated sensor holds about 26,000 readings, 4.5 MB per request. Two things keep the app quick:

- **Recent readings.** The API answers newest first (it sorts that way in its source). `WildlifeNlClient.recentReadings` reads the first 64 KB of the answer, a few hundred readings, and hangs up; `leadingObjects` in `lib.js` parses the whole objects of that cut-off text. The sensors list and the sensor panel on the map use `loadRecent`, which is why the list shows "over 423" readings for a large sensor: the total is not known until everything is loaded.
- **Everything only when needed.** A track, a sensor page and the data explorer need all readings and call `loadReadings`. The period is then filtered in the browser.

A deployment carries the animal's current location, which places the marker without any reading.

Measured against the test server with 13 sensors: the live map shows its markers in 0.4 s, the sensors list is complete in 1.2 s (about 0.6 MB), and the first track or sensor page of a large sensor takes about 1.5 s (4.5 MB).

## WildlifeNL API

The app follows the OpenAPI document the API serves at its root (`/openapi.json`), version `20261122` on both the live server (`live-api-wildlifenl.uu.nl`) and the test server (`test-api-wildlifenl.uu.nl`). The source is open: [UtrechtUniversity/wildlifenl](https://github.com/UtrechtUniversity/wildlifenl). The API sends `Access-Control-Allow-Origin: *`, so a static page can call it.

The calls that read, by where the app uses them. The calls that change something are in `ACTIONS` in `writes.js`, with their roles read from the server; the Account page lists them all.

| Call | Used for | Roles |
| --- | --- | --- |
| `POST /auth/`, `PUT /auth/` | Ask for a login code by email, then trade it for a credential (`token`, `scopes`, `email`, `userID`) | none |
| `GET /profile/me/` | Check the token, read the name and the roles | any account |
| `GET /openapi.json` | The Database page, and the roles and fields of every call that changes something | none |
| `GET /borne-sensor-deployment/me/active/`, before API `20261123` `GET /borne-sensor-deployment/active/` | The animals and their sensors | `herd-manager` |
| `GET /animals/` | The animals in a searched area, by `start`, `end`, `latitude`, `longitude`, `radius` | `nature-area-manager`, `wildlife-manager`, `herd-manager` |
| `GET /animal/{id}` | The animal on its page | `herd-manager` |
| `GET /borne-sensor-readings/sensor/{id}` | All readings of a sensor | `herd-manager` |
| `GET /detections/`, `GET /interactions/` | Detections and reports in a searched area, with the same query | `nature-area-manager`, `wildlife-manager`, `herd-manager` |
| `GET /visitation/` | Where people were in a living lab, per cell | `nature-area-manager`, `wildlife-manager`, `herd-manager` |
| `GET /interactions/me/`, `/responses/me/`, `/conveyances/me/`, `/contacts/me/`, `/tracking-readings/me/`, `/alarms/me/` | What is the account's own: the Mine section and the own layers of the map | any account |
| `GET /zones/me/` | The zones the account drew | `land-user`, `wildlife-manager` |
| `GET /interaction/{id}` | A report on its page | `wildlife-manager`, `researcher` |
| `GET /experiments/`, `/experiments/me/`, `/experiment/{id}` | Experiments | `researcher` |
| `GET /questionnaires/`, `/messages/`, `/responses/`, `/conveyances/`, `/interactions/`, `/contacts/`, `/tracking-readings/` + `experiment/{id}`, `GET /responses/questionnaire/{id}` | What hangs under an experiment. The last three per experiment exist on the test server only | `researcher` |
| `GET /questionnaire/{id}`, `/question/{id}`, `/answer/{id}`, `/message/{id}` | One record of each; a questionnaire comes with its questions and answer options | any account |
| `GET /alarms/` | All alarms | `administrator`, `researcher` |
| `GET /profiles/`, `GET /profile/{id}` | The accounts | `administrator` |
| `GET /user/{id}` | The name of a person | any account |
| `GET /species/`, `/species/{id}`, `/livinglabs/`, `/livinglab/{id}`, `/interactionTypes/`, `/roles/` | What every account may read | any account |

Not used on purpose: `POST /borne-sensor-reading/` and `POST /detection/` (machines send those), `POST` and `PUT /contact/` (the phone apps, over Bluetooth) and `DELETE /profile/me/`.

The roles for reading are also in `SCOPES` in `api.js`; the Account page draws its first table from it. When the API changes, update `SCOPES`, this table and the README together. The roles for changing are not in the code: they are read from the server, see "Changing things".

Errors are problem documents (`application/problem+json` with `title`, `detail` and sometimes `errors`). `problemText` in `lib.js` turns them into one sentence. A list endpoint answers `null` when there is nothing; `WildlifeNlClient.list` turns that into an empty array.

Tables render 200 rows at a time to stay fast with large sensors.

## Sign-in

Facts from the API's source that shaped the sign-in:

- The code has six digits. Three wrong tries delete the request; the user then needs a new code. A new code replaces the old one.
- A credential belongs to an email address and an app name together. Logging in again under the same app name returns the same token. `APP_NAME` in `api.js` is this app's name; do not change it without a reason, because users would get a new token and the name appears in the login email.
- Tokens do not expire and the API has no logout call. "Sign out" removes the token from the browser, nothing more.
- The API caches the roles of a token. After an administrator changes a role it can take a while before the API honours it.

The flow in `app.js`: `requestCode`, then `redeemCode`, then `startSession`, which calls `GET /profile/me/` before it stores anything. Signing in with a pasted token skips the first two steps. Any `401` later ends the session and returns to the sign-in card (`explain`).

## Browser storage

| Key | Where | Content |
| --- | --- | --- |
| `wnl-session` | `localStorage` when "Keep me signed in" is on, else `sessionStorage` | API address, token, email, user ID, name, roles |
| `wnl-theme` | `localStorage` | `light`, `dark` or `system` |
| `wnl-sensors` | `localStorage` | The sensor IDs the user added by hand |
| `wnl-found-animals:{server}:{user}` | `localStorage` | The animals a search of the live map found, each with the sensor it carries |
| `wnl-basemap` | `localStorage` | The chosen base map |
| `wnl-sidebar` | `localStorage` | Whether the navigation column is folded |
| `wnl-terrain` | `localStorage` | Whether 3D terrain is on |
| `wnl-map-layers` | `localStorage` | The layers panel: the open tab and per tab the hidden rows, the rows switched on that are off by default, folded groups, arrangement and sorting |
| `wnl-report-places:{server}` | `localStorage` | The places where reports were found |
| `wnl-share-location` | `localStorage` | The server and user ID of the account that switched on location sharing on this device |
| `wnl-server` | `localStorage` | The platform of the last sign-in, chosen again next time |
| `wnl-refresh` | `localStorage` | How often the app refreshes, in seconds; `0` is off. Once a minute when not set |
| `wnl-detection-places:{server}` | `localStorage` | The places where detections were found, so the next visit asks there first |
| `wnl-detection-sweep:{server}` | `localStorage` | When the app last looked through all of the Netherlands for detections and reports, and from which date |
| `wl_nl_client` | `localStorage` | The key of the app before 2.0.0. Read once, moved to `wnl-session`, then removed |

## Map

`map.js` has two classes on a shared base. `MapView` draws the points of one page with an optional track. `LiveMap` draws a marker per sensor, a coloured line and points per track, and the detections; it tells the page about clicks through callbacks. Markers are made the way Protect makes them (`markerImage`): a white disc with a green ring and the species icon, blue with a halo when selected, a rounded square for a sensor without an animal. The sensor source is clustered with Protect's values (radius 28 px, up to zoom 14), so markers that would overlap become one disc with a count. `MapView` can also draw a search circle and report clicks beside its points, which the detections page uses. Both take their data as plain lists and rebuild their GeoJSON sources in `sources()`, so after a style change (`style.load`) the same data is drawn again.

`BASEMAPS` holds the base maps. Four are OpenFreeMap vector styles (`positron`, `liberty`, `bright`, `fiord`), the same as in Protect. Three are picture tiles wrapped in a small style by `rasterStyle`: Esri World Imagery, the PDOK aerial photo of the Netherlands and OpenTopoMap. None needs a key, which is why they replace Protect's MapTiler satellite layer. `dark: true` marks a ground that needs light labels and the lighter track colours. The choice is stored under `wnl-basemap`; the default follows the theme. Labels use the font `Noto Sans Regular`, the glyphs OpenFreeMap serves, also on the picture maps.

3D terrain (`setTerrain`, `applyTerrain`) uses the open Terrain Tiles on AWS in the `terrarium` encoding, again without a key: a hillshade layer under the data and MapLibre's terrain with Protect's exaggeration (1.3) and pitch (55). The choice is stored under `wnl-terrain`. A style change drops sources and layers, so terrain and data are applied again on `style.load`.

The layers panel (`pages/map-layers.js`) follows the one of Protect: a tab per kind, and `drawTab` gives every tab the same search, arrangement, sorting, folding groups with a three-state tick, and the line to show, hide, unfold or fold all. What the person chose is kept under `wnl-map-layers`. `LiveMap.setItems(kind, items)` takes what each layer shows; an item carries `selected`, and the map tells the page what was clicked through `onPick(kind, id)`.

A phone has room for one panel (`NARROW` in `pages/map.js`: under 768 px wide, or under 480 px high for one held sideways): picking something closes the layers panel and opening the layers closes what was picked. Under 768 px wide the panels rise from the bottom, or stand at the left when the phone is held sideways, and `goTo` puts a place beside them: in the upper part of the map, or to the right. Under 480 px high MapLibre's two zoom buttons are left out, because the tools at the top right would run into them.

The live map page (`pages/map.js`) places its controls as Protect does: the Layers button top left, the tools as square buttons top right (`.map-tools`), MapLibre's zoom, north and locate bottom right, and the panels in one column beside the tools (`.map-cards`), where the layers panel shrinks so the selected sensor always fits under it. On a phone the column rises from the bottom. Measuring is a mode of `LiveMap`: while it is on, a click adds a point to a dashed line and the page adds up the legs.

A track draws every fix in its line but at most 2000 dots, and the popup of a point is made on the click, so a track of tens of thousands of points appears at once. A track is known by its slot in `TRACK_COLORS` (Protect's track colours), with a lighter set of the same hues for a dark ground.

### Updating MapLibre

MapLibre is pinned at 5.24.1, the last line that ships a single script that works from a CDN. Version 6 is modules only and needs its worker file served from the same origin, which would mean vendoring it or adding a build step. To update the pin, change the version in both tags in `index.html` and replace the integrity hashes:

```bash
curl -sL https://unpkg.com/maplibre-gl@VERSION/dist/maplibre-gl.js | openssl dgst -sha384 -binary | openssl base64 -A
curl -sL https://unpkg.com/maplibre-gl@VERSION/dist/maplibre-gl.css | openssl dgst -sha384 -binary | openssl base64 -A
```

If the script fails to load, the map area says so and the tables keep working.

## Detections

`GET /detections/` needs a centre and a radius of at most 10 km, and the API has no list of detectors. `detections.js` is the one module that deals with that; the live map and the Detections page both read from it and hear about changes through `onDetections`.

- `searchBox` covers a box with a honeycomb of circles (`circleGrid` in `lib.js`) and asks them one by one. More than 300 circles are refused with a hint to zoom in. The honeycomb lies fixed on the earth and every centre has a `key`, so the app knows which circles it asked before (`asked`, per kind, for the session).
- **Everything, without a list.** The API has no call for all detections, so `sweep` asks the 331 circles of `netherlandsGrid` in `lib.js`: the honeycomb inside a rough outline of the country, which leaves out the sea and the neighbours. Detections go first, then the reports, one request a second (`SWEEP_PACE_MS`), about six minutes each. It runs in the background: `detections.sweep` is its line of progress, `detections.busy` stays false, so the automatic refresh goes on. When it ends, `wnl-detection-sweep:{server}` keeps the moment and the start of the period. A next load skips it while that is under six hours old and the period starts no earlier (`sweepHolds`): the remembered places then hold everything. The refresh button of the Detections page starts it anyway, and Stop holds it off until the next load.
- **The view of the live map.** The page calls `lookAt(box)` when the map rests (`moveend`, 600 ms later). Up to 30 circles (`VIEW_CIRCLES`) are asked, each at most once in ten minutes (`FRESH_MS`); a larger view is left to the sweep. Only detections and reports: the animals of a view come with all their readings, so those wait for "Search this view".
- One worker (`work`) asks for both: the circles of the view first, then the next of the sweep. It shares the pace of `ask` with a search by a person, so together they stay under the limit.
- The API does not measure a radius over the ground: it takes a metre as 0.00001 degree in every direction (`models/Circle.go` in its source). Its 10 km is a circle of 0.1 degree, which in the Netherlands reaches 11 km north and south but under 7 km east and west. `circleGrid` and `coverPlaces` therefore work in degrees. Up to 2.4.0 they worked in metres, which left about an eighth of a searched view unasked.
- A search of an area also asks `GET /animals/` for an account that may read animals but not list the deployments (`searchesAnimals`). It asks for the last 48 hours only: the API sends every reading of the asked period along with each animal. Animals move, so no places are remembered for them and the load of the known places leaves them out.
- `searchCircle` spaces the requests 700 ms apart, about 85 a minute, under the API's default of 120 requests a minute per token (`RATE_LIMIT_MAX_REQUESTS` in the API's source). A `429` answer is waited out for 20 seconds and tried again.
- Every place with a detection is kept in `localStorage` under `wnl-detection-places:{server}`, rounded to about 100 metres. `coverPlaces` turns those places into the fewest circles, and that is all `loadDetections` asks.
- `detectorsOf` groups detections into detectors, one per `deploymentID` and place. The live map draws them as a diamond with a camera, Protect's shape for events.
- Reports from people (`GET /interactions/`, the same kind of call) are searched in the same circles and kept in `detections.reports`.

The design documents of the API (`docs/FunctionalDesign.md` in its repository) describe what detections are for: people view them on a map, and a detection of less than an hour old raises an alarm for every zone that contains it and lists its species.

A detection's `uri` comes from another system, so the app only makes it a link when `webLink` in `lib.js` accepts it as an `http` or `https` address.

### What Protect sends

The WildlifeNL connector of Protect (`shared/shared/integrations/connectors/wildlifenl.py`) posts one detection per species of a `SPECIES_DETECTION` event, which is how AddaxAI Connect pictures arrive: `deploymentID` is the camera's sensor ID, `sensorType` is `visual`, `start` and `end` are the capture time, `uri` is the link back, and `animals` holds one entry with the best confidence as a percentage and the event title as `description`.

The species goes in the field the server asks for: the connector reads it from the server's own `/openapi.json` (`detection_species_field`). Since API `20261122` both servers ask for `speciesName`, the exact Latin name; before that the live server asked for `speciesID`. An animal that Protect adds carries the entity's ear tag number as its `identifier`.

## Charts

`chart.js` wraps Apache ECharts 6.1.0. The script (about 1 MB) is added to the page the first time a chart is drawn, from unpkg with an integrity hash, so the map and the lists do not pay for it. To update it, change `ECHARTS_URL` and `ECHARTS_HASH`; the hash is made the same way as for MapLibre.

Rules the charts follow: one chart per metric, never two scales in one chart; a line keeps its colour while its sensor stays chosen (`colours` in `pages/explore.js`); a legend only when there is more than one line; the table under the charts holds the same numbers. The series colours are Protect's chart palette (`PALETTE`).

`metricSeries`, `bucketSeries` and `autoBucket` in `lib.js` turn readings into the points of a line. Speed is the straight-line distance between two fixes over the time between them.

## Content security policy

`index.html` carries a policy in a `<meta>` tag, because GitHub Pages cannot send headers. Scripts load only from this site and `unpkg.com`; there are no inline scripts, which is why the theme code is its own file. `connect-src` allows this site (also when served locally over HTTP) and any HTTPS address, because the WildlifeNL API address is a setting and the map tiles come from OpenFreeMap. `worker-src blob:` is for MapLibre's worker. A new external resource needs a new entry there.

## Tests

`npm test` runs `node --test`, which finds `tests/lib.test.js`. No packages to install. CI (`.github/workflows/ci.yml`) runs the same on every push and pull request.

There is no automated browser test in the repository, to keep it free of dependencies. Before a release, go through the checklist below in a browser, on a desktop and on a phone width, in both themes.

## Release

1. Check by hand: sign in with a code, sign in with a token, the live map with a track and the tabs of the layers panel, a detector that shows by itself after moving the map to it, the automatic refresh (the line under the top bar, a new reading on an open track and in the data explorer without losing the zoom, the setting on the Account page), the search, the animals list, an animal page and its sensor page, the data explorer, detections, a few record lists and records, the database page, the two tables on the Account page, a change on the test server (a report, a zone drawn on the map, the own profile), sign out, reload while signed in. Also: the sections of the navigation for the roles of the account, My reports, a report inside a running experiment with its questions (stop halfway and go on from the page of the report), the location switch on the Account page, and as a researcher a questionnaire with a jump, a copy of it and a delete with what hangs under it. Give a test report a moment of more than an hour ago, so nobody gets an alarm for it.
2. Update `VERSION` and move the Unreleased entries in `CHANGELOG.md` under the new version and date.
3. Commit and push to `main`. GitHub Pages publishes within a minute or two.

Browsers cache the JavaScript files for about ten minutes on GitHub Pages; a hard reload shows a new release at once.
