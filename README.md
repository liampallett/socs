# SOCS

The **S**olar **O**bservatories **C**ombined **S**earch (SOCS) is a tool for finding solar observations across several observatories at once, with a web interface and a command-line search. Give it a date range and it tells you what was observed, by which instrument, where on the Sun, and in which spectral lines, with a link to the data.

![The SOCS web view zoomed in on an IRIS observation at the west limb on 15 December 2026, with the selected field of view in magenta and the observation's details on the right](docs/images/socs-hero.webp)

> **Status:** early development. IRIS is the only source so far; HARPS, NEID, KPF and CHROTEL are planned.

## Quick start

Requires Python 3.13+ and [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/liampallett/socs && cd socs
uv sync

# Build the local index from the last 30 days of observations
uv run python src/runner.py --days 30

# Search it
uv run python src/search.py 2026-12-15 2026-12-16
```

```
start (UTC)          end (UTC)            source  type    observable                    url
2026-12-15 09:28:44  2026-12-15 10:33:47  iris    pointed C I 1354, C I 1356 +22        https://www.lmsal.com/solarsoft/irisa/data/level2_nrt/...
2026-12-15 11:05:41  2026-12-15 12:06:55  iris    pointed C I 1354, C I 1356 +22        https://www.lmsal.com/solarsoft/irisa/data/level2_nrt/...
2026-12-15 12:51:49  2026-12-15 13:47:23  iris    pointed C I 1354, C I 1356 +24        https://www.lmsal.com/solarsoft/irisa/data/level2_nrt/...
...
```

Search options:

| Option | Effect |
| --- | --- |
| `--source iris` | Only show results from one source. Repeat to include several. |
| `--include-calibration` | Include calibration observations, which are hidden by default. |

Dates are ISO 8601 (`2026-12-15` or `2026-12-15T09:30`) and are treated as UTC. An observation matches if it overlaps the range at all.

### Web interface

```bash
uv run uvicorn api:app --app-dir src --reload --port 8001
```

Then open http://127.0.0.1:8001. Pick a date range (all times UTC) and each IRIS observation appears as a box on a full-disk AIA 171 image from [Helioviewer](https://helioviewer.org), taken at the start of the range.

- **Select** an observation by clicking its box or list entry, or move through the list with the up and down arrow keys. The details panel shows its times, duration, pointing, field of view, observables and a link to the data in its archive.
- The disk image **switches to the middle of the selected observation**, and the other boxes dim, because they were taken at other times and the Sun has rotated since.
- **Zoom** with the "Zoom to observation" button or the Z key. The view glides in on the box and a sharper cut-out at AIA's native resolution fades in. While zoomed, the arrow keys glide from box to box.
- **Escape** zooms out, then deselects. Clicking the disk away from any box also deselects.

In Safari, choose dates from the calendar picker: typed dates aren't registered.

The same server exposes the JSON API behind the page, `GET /observations?start=…&end=…`, with interactive documentation at http://127.0.0.1:8001/docs.

## Data sources

| Source | Instrument | Type | Status |
| --- | --- | --- | --- |
| IRIS | Interface Region Imaging Spectrograph | Pointed (spectra + slit-jaw images) | Done |
| HARPS (via DACE) | HARPS solar telescope | Sun-as-a-star | Planned |
| NEID | NEID solar feed | Sun-as-a-star | Planned |
| KPF (via KOA) | Keck Planet Finder solar feed | Sun-as-a-star | Planned |
| CHROTEL | Chromospheric Telescope | Full disk | Planned |

Each observation is stored with its instrument, start and end time, observation type, pointing and field of view (for pointed observations), spectral lines or channels, a data link, and the raw header from the source.

## How it works

```
scrapers/  ──►  Record  ──►  SQLite index  ──►  search CLI
(one per        (shared       (upsert, so    └─►  FastAPI  ──►  web page
 source)         model)        re-runs are         (JSON)       (disk view)
                               safe)
```

- **Scrapers** (`src/scrapers/`) each know how to talk to one archive and turn its metadata into `Record`s. They all share the `Scraper` interface in `base_model.py`.
- **The model** (`base_model.py`) is a set of frozen dataclasses that validate themselves: times must be timezone-aware UTC, end can't precede start, pointed observations need coordinates and full-disk ones mustn't have them.
- **Storage** (`storage.py`) upserts records into SQLite using SQLAlchemy Core and runs the overlap search.
- **The runner** (`runner.py`) harvests every scraper into the index and exits non-zero if any source failed, so it can run on a schedule.
- **The API** (`api.py`) serves search results as JSON with FastAPI, and serves the web page from `web/`.
- **The web page** (`web/`) is plain HTML, CSS and JavaScript with no build step. It fetches results from the API, loads a matching full-disk image from Helioviewer, and draws each pointed observation's field of view on it.

Built with Python, httpx, SQLAlchemy, FastAPI and pytest, plus vanilla JavaScript for the page.

## Engineering decisions

**A cached index rather than live queries.** Archives differ in speed, format and reliability, and none of them can be searched together. Harvesting metadata into one local index makes cross-archive search a single query. The trade-off is freshness: results are only as current as the last harvest.

**Recursive windowing for IRIS.** The Heliophysics Coverage Registry returns at most 400 results per query with no paging. The scraper searches in week-long windows and, when a window hits the cap, splits it in half and recurses down to a one-minute floor (the API's time precision). If a one-minute window still overflows, it logs a warning instead of silently dropping data.

**`eventId` as the IRIS identifier.** `iris_obsid` identifies an observing *programme* and is reused across many observations, so it can't be a key. The registry's `eventId` is unique per observation.

**Layered error handling.** Each layer handles a different kind of failure. Transient network and server errors are retried with exponential backoff. A single malformed event is logged and skipped without losing the rest of the batch. A failing source doesn't stop the others. Anything missed is caught up by the next scheduled run, because upserts make re-harvesting safe.

**SQLite with SQLAlchemy Core.** There's no server to run while the project is small. Moving to Postgres later should mostly mean changing the connection URL.

**Calibration as a flag, not a type.** Whether an observation is calibration and what kind of observation it is are separate questions, so they're separate fields. Calibration runs are kept but hidden from search by default.

**Plain JavaScript for the web page.** It is one page with a handful of interactions, so a framework would add a build step and a second toolchain for little gain. The page builds everything with DOM methods and `textContent`, never `innerHTML`, because the text it shows comes from outside archives.

**Image requests wait for the selection to settle.** Every selection and zoom asks Helioviewer for a new image, so a request only goes out once the selection has stayed put for 300 ms. Holding an arrow key sends nothing until it is released, and images already loaded are reused instead of fetched again. The future timeline scrubber will use the same mechanism.

**Raw headers stored alongside parsed fields.** Every record keeps the source's full metadata as JSON, so new fields can be pulled out later without harvesting again.

## Project structure

```
.
├── scripts/
│   └── save_iris_sample.py     # save live HCR responses as test fixtures
├── src/
│   ├── api.py                  # FastAPI app: JSON search endpoint, serves web/
│   ├── base_model.py           # Record, FOV, PointingCoords, Scraper interface
│   ├── runner.py               # harvest all sources into the index
│   ├── search.py               # search CLI
│   ├── storage.py              # schema, upsert and search
│   └── scrapers/
│       └── iris.py             # IRIS via the Heliophysics Coverage Registry
├── tests/
│   ├── fixtures/               # recorded HCR responses
│   ├── test_base_model.py
│   ├── test_iris.py
│   └── test_storage.py
└── web/
    ├── index.html              # search form, disk view and details panel
    ├── app.js                  # results, boxes, selection, zoom and the details panel
    └── styles.css
```

Run the tests with `uv run pytest`.

## Roadmap

- Add the remaining sources: HARPS, NEID, KPF, CHROTEL, then CHASE and SST.
- A timeline under the disk view, one lane per instrument with a scrubber, so full-disk and Sun-as-a-star observations (which have no box) can be browsed alongside pointed ones and coordinated observations show up as overlapping bars.
- Finding coordinated observations: matching on overlapping time windows, plus overlapping fields of view when both are pointed.
- Correcting the other boxes for solar rotation when the disk image is from a different time.
- Caching Helioviewer images on the server, so the page is faster and doesn't depend on Helioviewer being up.
- A readable per-instrument summary in the details panel, starting with IRIS line lists and slit-jaw channels decoded from the OBS ID.
- Previews for each observation, generated where the archive doesn't provide them.
- Scheduled harvesting (GitHub Actions) and a hosted index.
- Secondary search fields such as seeing and signal-to-noise.

## Licence and acknowledgements

MIT. See [LICENSE.md](LICENSE.md).

IRIS metadata comes from the [Heliophysics Coverage Registry](https://www.lmsal.com/hek/hcr) run by LMSAL. IRIS is a NASA Small Explorer mission developed and operated by LMSAL. Project developed with guidance from Dr Alex Pietrow (AIP Potsdam) and Dr Malcolm Druett (The University of Sheffield).
