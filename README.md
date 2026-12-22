# Fire Globe Card

![Fire Globe Card showing bushfire boundaries and incidents on a globe](docs/screenshot.png)

A Home Assistant dashboard card that shows Australian bushfire boundaries and incidents on an interactive 3D globe or flat map. Fires are coloured by type and sized by area, with optional wind arrows from the German Weather Service (DWD) model.

> **Scientific product, not for safety-of-life decisions.** Fire boundaries come from Geoscience Australia and are provided for information only. For warnings and evacuation advice, use your state emergency service or official alert channels.

---

## Contents

- [Features](#features)
- [What works out of the box](#what-works-out-of-the-box)
- [Requirements](#requirements)
- [Installation](#installation)
- [Enabling the incident feeds](#enabling-the-incident-feeds)
- [Configuration](#configuration)
- [Using the card](#using-the-card)
- [Data sources and credits](#data-sources-and-credits)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Building from source](#building-from-source)
- [Licence](#licence)

---

## Features

### Fire boundaries and circles
- Near real-time bushfire boundaries from the Geoscience Australia National Bushfire Boundaries service.
- At low zoom, each fire is a circle sized by its area (square root scale, with minimum and maximum sizes). As you zoom in, the circles fade out and the boundary shapes fade in.
- Filter boundaries by Geoscience type: Bushfire, Prescribed Burn, Current Burnt Area, Vegetation Fire Parks, and Unknown.

### Incident points
- Points from three Home Assistant feeds (see [Enabling the incident feeds](#enabling-the-incident-feeds)): Queensland Bushfire Alert, NSW Rural Fire Service, and Aus EmergencyAPI (DataQuoll).
- Points are dropped when a national boundary for the same state sits within 2 km, so one fire is not drawn twice.
- Aus EmergencyAPI points can be filtered by incident type, for example only bushfires or only "All fire types".

### Colours
- Colour by incident type across six groups: Bushfire (including structure, grass, vehicle and other fires, fire bans and burnt areas), Prescribed burn, Flood, Storm / cyclone, Earthquake / extreme heat, and Rescue / medical / hazmat. Anything else uses an "Other" colour.
- Separate settings for the outline, wind arrows, wind arrow outline and wind speed text.
- Colours can be picked with a swatch or typed as hex. Add two more hex digits for opacity (for example `#e4572e80`).

### Names for unnamed fires
- Many fires have no name in the boundary data. The card fills these in from:
  1. The nearest locality in the Queensland Bushfire feed, if one is within 1 km.
  2. Otherwise, OpenStreetMap via the Overpass API: the nearest street and suburb, or the local government area.
- OpenStreetMap lookups run one at a time, pause between requests, and are cached in the browser for 14 days.
- The details panel shows where each name came from.
- Turn this off with `lookup_place_names: false`.

### Wind arrows (optional)
- 10 m wind from the DWD AICON model (global, about 28 km grid), drawn as arrows that point where the wind blows.
- Arrow colour, outline, size and opacity are configurable.
- Optional speed labels in km/h.
- Spacing follows the zoom level, so the arrows stay evenly spread on screen.
- Off by default.

### Map and navigation
- Globe or flat (Mercator) projection.
- Seven map styles, switchable from the map itself: Dark streets, Light streets, Bright streets, Minimal grey, Topographic, Shaded relief, and Satellite.
- Hover tooltip with name, type, area, state, agency and capture date (can be turned off). Shown on devices with a mouse. Touch screens use the details panel instead, so a tap does not leave a second box on the map.
- **Set as default view** saves the current zoom and centre in your browser. **Reset view** returns to it.
- Editor values for centre and zoom override the saved view, so you can set one default for every device.

### Details panel
- Click any fire or incident to see its details: name, type, ignition date, capture date and method, area, perimeter, state, agency, and more.
- Show the panel **below the map**, or as a **draggable, resizable overlay on the map** with a "Panel on map" toggle. The overlay's size and position are remembered in your browser. On narrow screens (under 600 px wide), the overlay becomes a full-width sheet along the bottom of the map.
- Turn click-to-details off if you only want the hover.

### Refresh and status
- Fire data refreshes every 10 minutes by default (1 to 120 minutes).
- Wind refreshes every 20 minutes by default (5 to 120 minutes). The model updates every 3 hours.
- The panel shows how many active fires there are, when the data was last updated, and any load errors.
- Credits for each source appear under the map, and only while that source is on.

### Visual editor
The card has a full visual editor, grouped into six tabs:

| Tab | What it controls |
|---|---|
| **Map** | Map style, projection, height, starting zoom, centre |
| **Fires** | Data service URL, refresh, circle/shape zoom fade, fill, circle size, outline, labels, hover, place-name lookup |
| **Sources** | Turn each source on or off, filter boundary types and incident types |
| **Panel** | Click-to-details, below-map or overlay, maximum panel height |
| **Wind** | Show wind, arrow spacing, opacity, outline, speed labels, size, refresh |
| **Colours** | Colour for each incident type, outline, and wind colours |

---

## What works out of the box

Install the card and it works with **no extra setup**:

- The globe and map styles
- National fire boundaries from Geoscience Australia
- Circles, shapes, labels, hover and details
- Place names for unnamed fires (from OpenStreetMap)
- Wind arrows, once you turn on **Show wind arrows**

The incident points (the dots for individual incidents) need the feeds below. Queensland and NSW are added with a few lines of YAML, and DataQuoll (Aus EmergencyAPI) needs an integration installed and a free key. Without them, the boundaries still show, and only the points layers are empty.

---

## Requirements

- **Home Assistant**, recent enough to support custom Lovelace cards and the sections dashboard.
- **A browser with internet access.** The map library is included in the card file, so it is not downloaded separately. The card loads map data directly in the browser, from these hosts:
  - `tiles.openfreemap.org` (map styles and fonts)
  - `services-ap1.arcgis.com` (fire boundaries)
  - `maps.dwd.de` (wind)
  - `overpass.private.coffee` and `overpass-api.de` (place names)
  - `tile.opentopomap.org` and `server.arcgisonline.com` (topographic, shaded and satellite styles, only if you use them)

  If your network blocks any of these, the matching layer will not load.
- **Optional:** the incident feeds listed in [Enabling the incident feeds](#enabling-the-incident-feeds).

### API keys

| Service | Key needed? | Where it's used | How to get one |
|---|---|---|---|
| Geoscience Australia boundaries | No | The card (browser) | Not required |
| DWD wind (AICON) | No | The card (browser) | Not required |
| OpenStreetMap place names (Overpass) | No | The card (browser) | Not required |
| Map styles (OpenFreeMap, OpenTopoMap, Esri) | No | The card (browser) | Not required |
| Queensland Bushfire Alert | No | Home Assistant feed (`configuration.yaml`) | Not required |
| NSW Rural Fire Service | No | Home Assistant feed (`configuration.yaml`) | Not required |
| **Aus EmergencyAPI (DataQuoll)** | **Yes** | Home Assistant integration | Free key from [emergencyapi.com/signup](https://emergencyapi.com/signup). The free key allows 5,000 requests per day. |

Only the Aus EmergencyAPI feed needs a key. You enter it when you set up its integration in Home Assistant, not in the card. Without a key the incident points from that feed will not appear. The Queensland and NSW feeds and all the boundary, wind and map features work without one.

The free key is limited to 5,000 requests per day. Check emergencyapi.com for the current limits and whether any features, such as historical incident data, need a paid plan.

---

## Installation

Choose one of the two methods below.

### Option A: Marketplace (Home Assistant 2026.11 or newer)

From Home Assistant 2026.11, HACS is built in as the **Marketplace**, found under **Settings → Marketplace**. The first time you open it, accept the warning.

1. Go to **Settings → Marketplace**.
2. Search for **Fire Globe Card** and open it, then select **Install**.
3. Reload your browser (see [Clearing the cache](#clearing-the-cache)).

If the card is not in the catalog, use the Marketplace's option to add a custom repository from a link, and enter `https://github.com/caitotheonlypotato/fire-globe-card`.

The Marketplace only installs a repository laid out as a dashboard card. The repository must contain:

```text
dist/fire-globe-card.js   the card, named after the repository
hacs.json                 describes the card to the Marketplace
README.md                 with at least one screenshot
```

The repository must be public on GitHub. If the install fails with a message about `hacs.json` or the file name, use the manual install below.

The Marketplace adds the card to your Lovelace resources automatically.

### Option B: Manual install (any version)

1. Download `fire-globe-card.js` from the repository's **Releases** page, or from the `dist/` folder if there is one. Use the file itself, not the whole repository.
2. Copy it into your Home Assistant `config/www/` folder. For example:
   ```
   config/www/fire-globe-card/fire-globe-card.js
   ```
   You can do this with the **File editor** or **Studio Code Server** add-ons, or through a Samba or SFTP share.
3. In Home Assistant, go to **Settings → Dashboards**.
4. Click the menu (⋮) in the top right and choose **Resources**.
5. Click **Add resource** and enter:
   - **URL:** `/local/fire-globe-card/fire-globe-card.js`
   - **Resource type:** `JavaScript module`
6. Click **Create**.
7. Reload your browser (see [Clearing the cache](#clearing-the-cache)).

> If you put the file directly in `config/www/` instead, the URL is `/local/fire-globe-card.js`.

### Adding the card to a dashboard

1. Open the dashboard and click **Edit**.
2. Click **Add card**, then search for **Manual** at the bottom of the list.
3. Paste a configuration, for example:

   ```yaml
   type: custom:fire-globe-card
   ```

   That is enough to start. Every setting has a default, and you can change them in the visual editor.

4. Click **Save**.

You can also search for **Fire Globe Card** in the card picker, which opens the same editor.

### Clearing the cache

Browsers keep older copies of JavaScript files. After installing or updating the card, do one of these:

- **Desktop:** press **Ctrl+Shift+R** (Windows and Linux) or **Cmd+Shift+R** (Mac).
- **Phone or tablet:** close the Home Assistant app or browser tab completely, then reopen it.

If the card still does not appear, check that the resource URL in **Settings → Dashboards → Resources** matches the file's location exactly.

---

## Enabling the incident feeds

The incident points come from Home Assistant's `geo_location` feeds. Each feed creates one entity per incident, with its latitude and longitude, and the card reads those entities from Home Assistant's own state. The card does not call these services itself.

The Queensland and NSW RSS feeds are built into Home Assistant. You set them up by adding entries to **`configuration.yaml`**, not through the UI. Add these lines, check the file is valid, and restart Home Assistant:

```yaml
geo_location:
  - platform: qld_bushfire
    radius: 1000
  - platform: nsw_rural_fire_service_feed
    radius: 1000
```

`radius` is in kilometres, measured from your Home Assistant location (set under **Settings → System → General**). The default is 20 km, so without a larger radius you will only see incidents near your home. The value above is an example. Choose one that covers the area you want on the map. You can also add `categories` to keep only some alert levels, for example `'Emergency Warning'` and `'Watch and Act'`. See the Home Assistant documentation for each feed for all the options.

| Feed (Home Assistant name) | Source name | Set up in | Shows | Card setting |
|---|---|---|---|---|
| **Queensland Bushfire Alert** | `qld_bushfire` | `configuration.yaml` | Queensland incidents. Also provides place names for unnamed fires within 1 km. | `show_qld_feed` |
| **NSW Rural Fire Service Incidents** | `nsw_rural_fire_service_feed` | `configuration.yaml` | NSW incidents | `show_nsw_feed` |
| **Aus EmergencyAPI (DataQuoll)** | `emergencyapi` | Installed separately, then added through the UI (see below) | Incidents within up to 500 km of your home (the feed's maximum radius) | `show_aus_emergencyapi`, `aus_event_types` |

### Aus EmergencyAPI (DataQuoll)

The DataQuoll (Aus EmergencyAPI) feed is not built into Home Assistant, so its integration must be installed first. Unlike Queensland and NSW, it is not added through `configuration.yaml`:

1. Install the EmergencyAPI integration from **Settings → Marketplace**, then restart Home Assistant. If it is not in the catalog, add its GitHub repository as a custom repository.
2. Get a free API key from [emergencyapi.com/signup](https://emergencyapi.com/signup). The free key allows 5,000 requests per day.
3. Go to **Settings → Devices & services → Add integration**, search for the EmergencyAPI integration, and enter your key.

The integration is set up in the UI, not in YAML. See [API keys](#api-keys).

**The radius controls which incidents appear.** The integration only creates entities for incidents within its radius of your home, and the maximum radius is 500 km. Incidents further away never reach the card, so one home location cannot cover the whole country. For example, a home in south-east Queensland will show Queensland and northern NSW incidents, but not Perth or Hobart. To change the radius, open the integration's configure page (**Settings → Devices & services → EmergencyAPI**), then reload the integration. Check the integration's own documentation for its default value and update interval.

### What to expect

- The switches in the card are **on by default**. If a feed is not set up, its points do not appear and there is no error message. An empty points layer usually means the feed is missing from `configuration.yaml`, the radius is too small, or there are no current incidents in range.
- Points are not duplicated: an incident within 2 km of a national boundary for the same state is hidden.
- The Queensland and NSW feeds update about every 5 minutes. The card refreshes from Home Assistant's state, so you do not need a separate refresh setting for them.

---

## Configuration

Most settings are easiest to change in the visual editor. You can also write them in YAML. Only the settings you change need to be saved. Anything you leave out uses its default.

### Minimal example

```yaml
type: custom:fire-globe-card
height: 500
basemap: dark
projection: globe
show_geoscience: true
show_qld_feed: true
show_nsw_feed: true
show_aus_emergencyapi: true
show_wind: false
```

### Example with a fixed view and wind on

```yaml
type: custom:fire-globe-card
projection: mercator
zoom: 4.5
center_lat: -33.8
center_lng: 151.0
show_wind: true
wind_spacing_px: 70
wind_refresh_minutes: 20
aus_event_types:
  - bushfire
  - grass_fire
```

### Settings reference

**Map**

| Key | Default | Meaning |
|---|---|---|
| `basemap` | `dark` | `dark`, `light`, `bright`, `positron`, `topo`, `shaded`, `satellite` |
| `projection` | `globe` | `globe` or `mercator` (flat) |
| `height` | `500` | Map height in pixels (200 to 1200) |
| `zoom` | `1.2` | Starting zoom |
| `center_lat` | `-25` | Starting centre latitude |
| `center_lng` | `135` | Starting centre longitude |

**Fire boundaries**

| Key | Default | Meaning |
|---|---|---|
| `show_geoscience` | `true` | Show Geoscience Australia boundaries |
| `geo_fire_types` | all | List of boundary types to keep (see the editor for the options) |
| `arcgis_url` | national layer | Replace the boundary service URL. Leave blank to use the default. |
| `refresh_minutes` | `10` | How often fire data reloads (1 to 120) |
| `fade_start_zoom` | `4` | Circles fully visible up to this zoom |
| `fade_end_zoom` | `6` | Shapes fully visible from this zoom |
| `fill_opacity` | `0.45` | Shape fill strength (0 to 1) |
| `marker_scale` | `0.8` | Circle size multiplier |
| `marker_min` | `3` | Smallest circle, in pixels |
| `marker_max` | `18` | Largest circle, in pixels |
| `outline_width` | `1.5` | Outline width in pixels |

**Incident points**

| Key | Default | Meaning |
|---|---|---|
| `show_qld_feed` | `true` | Queensland Bushfire Alert points |
| `show_nsw_feed` | `true` | NSW Rural Fire Service points |
| `show_aus_emergencyapi` | `true` | Aus EmergencyAPI (DataQuoll) points |
| `aus_event_types` | all | List of incident types to keep, for example `bushfire`, `grass_fire`, `flood`. Leave empty for all. A type also matches longer names that contain it, so `bushfire` matches `large_bushfire`. |

**Labels and names**

| Key | Default | Meaning |
|---|---|---|
| `show_labels` | `true` | Show names on the map |
| `label_max_length` | `14` | Longer names are shortened with "…" on the map (the panel shows the full name) |
| `lookup_place_names` | `true` | Look up OpenStreetMap place names for unnamed fires |

**Panel and hover**

| Key | Default | Meaning |
|---|---|---|
| `show_hover` | `true` | Tooltip when hovering over a fire (mouse only; not shown on touch screens) |
| `show_details` | `true` | Fill the details panel when a fire is clicked |
| `details_position` | `below` | `below` the map, or `overlay` (on the map, draggable; a full-width bottom sheet on narrow screens) |
| `details_height` | `0` | Maximum panel height in pixels. `0` means the panel grows to fit. |

**Wind**

| Key | Default | Meaning |
|---|---|---|
| `show_wind` | `false` | Show wind arrows |
| `wind_spacing_px` | `60` | Distance between arrows on screen (40 to 120) |
| `wind_size` | `0.9` | Arrow size multiplier (0.3 to 2) |
| `wind_opacity` | `0.9` | Arrow and text opacity |
| `wind_outline_width` | `2` | Arrow outline width in pixels |
| `show_wind_speed` | `true` | Show speed in km/h in each arrow |
| `wind_refresh_minutes` | `20` | How often wind data reloads (5 to 120) |

**Colours** (hex, for example `#e4572e`; add two digits for opacity)

| Key | Default | Used for |
|---|---|---|
| `colour_bushfire` | `#e4572e` | Bushfires and other fire types |
| `colour_prescribed_burn` | `#4daf4a` | Prescribed and planned burns |
| `colour_flood` | `#1e88e5` | Floods |
| `colour_storm` | `#8e24aa` | Storms, cyclones, fallen trees |
| `colour_earthquake` | `#8d6e63` | Earthquakes, extreme heat |
| `colour_rescue` | `#d81b60` | Rescue, medical, vehicle accident, hazmat |
| `colour_other` | `#9e9e9e` | Anything not listed above |
| `outline_colour` | `#ffffff` | Outlines around fires and points |
| `wind_colour` | `#ffffff` | Wind arrows |
| `wind_outline_colour` | `#000000` | Wind arrow outline |
| `wind_label_colour` | `#000000` | Wind speed text |

**Advanced**

| Key | Meaning |
|---|---|
| `view_key` | Name for the saved view. Use a different value on each card if you have several and want each to remember its own view. Set in YAML only. |

### Saving a view

Pan and zoom the map to where you want it, then click **Set as default view**. This saves the view in your browser only. To make the same view apply on every device, enter the centre and zoom in the editor (**Map** tab). Editor values take priority over the saved view.

---

## Using the card

- **Click** a fire or incident to show its details. Click ✕ to clear the selection.
- **Hover** over a fire to see a quick summary (mouse only; on touch screens, tap a fire to see its details in the panel).
- **Drag** on the map to pan, and use the mouse wheel or pinch to zoom. The zoom buttons are at the bottom left of the map.
- Use the **map style** menu (top right of the map) to change the basemap. This choice is saved in your browser. The menu and the **Panel on map** toggle are stacked together in the top right, so they never overlap.
- Use **Panel on map** to move the details panel onto the map. You can drag it by its header and resize it from the bottom-right corner.
- Use **Reset view** to return to your saved default view.

---

## Data sources and credits

The card shows these credits under the map, and only for sources that are currently on and have data.

| Source | Used for | Licence and credit |
|---|---|---|
| Geoscience Australia, National Near Real-Time Bushfire Boundaries | Fire boundaries | Fire boundaries © Commonwealth of Australia (Geoscience Australia), CC BY 4.0 |
| Queensland Bushfire Alert (QFD) | Queensland incident points and names | CC BY 4.0 |
| NSW Rural Fire Service | NSW incident points | © State of New South Wales (NSW RFS), CC BY 4.0 |
| Aus EmergencyAPI (DataQuoll) | Incident points | See dataquoll.io/attribution |
| Emergency Management Victoria | Victorian incidents from DataQuoll | © State of Victoria, CC BY 3.0 AU |
| Deutscher Wetterdienst (DWD), AICON model | Wind arrows | © Deutscher Wetterdienst (DWD) |
| OpenStreetMap (Overpass API) | Place names | © OpenStreetMap contributors, ODbL |
| OpenFreeMap / OpenMapTiles | Dark, light, bright, positron styles | © OpenFreeMap, © OpenMapTiles, © OpenStreetMap contributors |
| OpenTopoMap | Topographic style | © OpenTopoMap, CC-BY-SA |
| Esri | Shaded relief and satellite styles | Tiles © Esri |
| MapLibre GL JS 5.0.0 | Map library, included in the card file | BSD 3-Clause |

Check each source's current terms before reusing its data, especially if you redistribute screenshots or build on the card. The card shows the credits above so that users see them while using it. Please keep those credits if you modify the card.

---

## Troubleshooting

**The card shows "Custom element doesn't exist" or nothing at all**
The resource is not loaded. Check **Settings → Dashboards → Resources** for the URL, make sure the type is **JavaScript module**, and clear your browser cache.

**The map is grey or blank**
The map library is part of the card file, so this is usually a blocked map style or data host. See **The map loads but the basemap is blank** below. Open the browser console (F12) for the exact error.

**The map loads but the basemap is blank**
The map style host (`tiles.openfreemap.org`) is blocked, or your chosen style (for example Esri satellite) is unavailable. Try another map style, or check the browser console.

**There are no fire boundaries**
Check that **Show Geoscience boundaries** is on in the **Sources** tab. Then look for "Could not load fire data" in the details panel. That message includes the reason, such as a blocked request or a service error. Boundaries reload at the refresh interval set in the **Fires** tab.

**There are no incident points**
This is almost always because the feed is not set up in `configuration.yaml` (Queensland and NSW), the EmergencyAPI integration is not installed (DataQuoll), or there are no current incidents in range. See [Enabling the incident feeds](#enabling-the-incident-feeds). Check that the `geo_location` entities exist and have latitude and longitude. Also check that the relevant **Show … feed** switch is on, and that **Aus EmergencyAPI** types in the **Sources** tab are not filtering out what you expect.

**Wind arrows don't appear**
Turn on **Show wind arrows** in the **Wind** tab. If the details panel says "Wind unavailable", the DWD service may be down or blocked. Wind is only drawn inside Australia's bounds, so it will not appear when the map is zoomed out to the rest of the world.

**Unnamed fires show "Unnamed bushfire (QLD)" and never get a place name**
Place names come from OpenStreetMap and are looked up slowly, one at a time. Wait a few minutes. If it still fails, check the browser console for "place lookup failed", which usually means the Overpass servers are busy. The card retries automatically on the next refresh. Turn this off with `lookup_place_names: false` if you do not want these requests.

**My saved view or panel position reset**
These are stored in your browser. Clearing site data, using a private window, or switching browsers resets them.

**Changes in the editor do not appear**
Save the dashboard and reload the browser. For a new version of the card, clear the cache as described above.

---

## Limitations

- **Australia only.** The wind bounds, state codes, incident services and place-name lookup are all set up for Australia.
- **Boundaries come from a near real-time service.** Fire extents can lag the actual fire, and a fire can disappear from the layer when the source stops reporting it.
- **Wind is a model, not observations.** The DWD AICON model is on a grid of about 28 km and updates every 3 hours.
- **Service endpoints are fixed in the code.** Only the boundary service URL can be changed in the editor. If a data provider changes its address, the card needs an update.
- **Place names depend on OpenStreetMap servers,** which are public and rate-limited. Lookups are slow on purpose.
- **Browser-side requests.** Each browser contacts the third-party services directly, so those services see that browser's IP address. The card does not send any Home Assistant data to them.
- **Not a warning system.** Do not rely on this card for evacuation, safety or emergency decisions.

---

## Building from source

The repository holds the unbundled card in `src/fire-globe-card.js`. `dist/fire-globe-card.js`, the file Home Assistant loads, is built from it with [esbuild](https://esbuild.github.io/), which also bundles MapLibre GL JS 5.0.0 into the file.

```bash
npm install
npm run build
```

The build writes `dist/fire-globe-card.js` and keeps MapLibre's BSD 3-Clause licence text in the file header.

---

## Licence

This project is licensed under the MIT Licence. See [LICENSE](LICENSE). The built card file also includes MapLibre GL JS, which is licensed under the BSD 3-Clause Licence. Its notice is in the header of `dist/fire-globe-card.js`.

Third-party data and libraries keep their own licences, as listed in [Data sources and credits](#data-sources-and-credits).
