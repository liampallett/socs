const SCALE = 2.4;
const SIZE = 1024;
let selectedRect = null;
let selectedRow = null;
const rows = new Map();    // <li> -> { obs, rect }, so the keyboard can select a row

const startDate = document.getElementById("start-date");
const startTime = document.getElementById("start-time");

const endDate = document.getElementById("end-date");
const endTime = document.getElementById("end-time");

const results = document.getElementById("results");

const sunImg = document.getElementById("sun");
const sunContainer = document.querySelector(".sun-container");
const stage = document.getElementById("stage");
const detailImg = document.getElementById("detail");

// Zoom settings. The stage (image + boxes) is scaled with a CSS transform; once it settles, a sharper
// Helioviewer cut-out centred on the observation fades in over the blurry magnified full-disk image.
const MAX_ZOOM = 8;
const BOX_FILL = 0.4;            // a zoomed box takes up about 40% of the view
const DETAIL_PX = 1024;          // size of the sharp cut-out request
const AIA_NATIVE_SCALE = 0.6;    // arcsec per pixel; no point asking Helioviewer for finer
let zoomed = false;

// Requests wait until the selection has settled, so holding an arrow key doesn't fire one per row.
const SETTLE_MS = 300;
let sunTimer = null;
let detailTimer = null;
let latestSunUrl = null;
let rangeStart = null;    // start of the current search, where the disk sits when nothing is selected
const loadedSunUrls = new Set();    // images the browser already has, so they can be shown instantly

function parseUtc(iso) {
    return new Date(/Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
}

// e.g. 18 min 4 s, or 1 h 12 min for anything an hour or longer.
function formatDuration(ms) {
    const totalSeconds = Math.round(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) return `${hours} h ${minutes} min`;
    if (minutes > 0) return `${minutes} min ${seconds} s`;
    return `${seconds} s`;
}

function midpoint(obs) {
    return new Date((parseUtc(obs.start_time).getTime() + parseUtc(obs.end_time).getTime()) / 2);
}

function sunUrl(date) {
    const params = new URLSearchParams({
        date: date.toISOString(),
        imageScale: SCALE,
        layers: "[10,1,100]",
        x0: 0, y0: 0,
        width: SIZE, height: SIZE,
        display: true,
    });
    return `https://api.helioviewer.org/v2/takeScreenshot/?${params}`;
}

// Show the full-disk image for a given time. The current image stays up while the new one loads
// off-screen, then swaps in. The timeline scrubber can call this too.
function showSunAt(date) {
    clearTimeout(sunTimer);
    sunTimer = setTimeout(() => {
        const url = sunUrl(date);
        latestSunUrl = url;

        if (loadedSunUrls.has(url)) {
            sunImg.src = url;
            return;
        }
        const preload = new Image();
        preload.addEventListener("load", () => {
            loadedSunUrls.add(url);
            if (url === latestSunUrl) sunImg.src = url;    // ignore it if the selection has moved on
        });
        preload.src = url;
    }, SETTLE_MS);
}

detailImg.addEventListener("load", () => detailImg.classList.add("ready"));

// The container stays in "loading" (image and boxes hidden) until the new image has arrived.
sunImg.addEventListener("load", () => {
    loadedSunUrls.add(sunImg.src);
    sunContainer.classList.remove("loading");
});
sunImg.addEventListener("error", () => sunContainer.classList.remove("loading"));
const boxes = document.getElementById("boxes");
boxes.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);

const details = document.getElementById("details");
const placeholder = details.querySelector(".placeholder");

function select(obs, rect, li) {
    selectedRect?.classList.remove("selected");
    selectedRow?.classList.remove("selected");

    if (rect) {
        rect.classList.add("selected");
        boxes.appendChild(rect);
    }
    li.classList.add("selected");
    boxes.classList.add("has-selection");    // dims the other boxes: they were taken at other times

    selectedRect = rect;
    selectedRow = li;
    showDetails(obs);
    showSunAt(midpoint(obs));

    // While zoomed, moving the selection glides to the new box (or back out if it has none).
    if (zoomed) {
        if (rect) zoomTo(obs);
        else resetZoom();
    }
}

// Back to the overview: nothing highlighted, every box at full strength, disk at the start of the range.
function deselect() {
    selectedRect?.classList.remove("selected");
    selectedRow?.classList.remove("selected");
    selectedRect = null;
    selectedRow = null;

    boxes.classList.remove("has-selection");
    details.replaceChildren(placeholder);
    resetZoom();
    if (rangeStart) showSunAt(rangeStart);
}

// Clicking the disk anywhere except on a box deselects.
boxes.addEventListener("click", (event) => {
    if (event.target === boxes) deselect();
});

function isPointed(obs) {
    return obs.pointing_x_arcsec != null && obs.pointing_y_arcsec != null
        && obs.fov_width_arcsec != null && obs.fov_height_arcsec != null;
}

function zoomTo(obs) {
    if (!isPointed(obs)) return;

    // Box centre and size in viewBox units (1024 across), the same maths as drawing the box.
    const centreX = SIZE / 2 + obs.pointing_x_arcsec / SCALE;
    const centreY = SIZE / 2 - obs.pointing_y_arcsec / SCALE;
    const boxSize = Math.max(obs.fov_width_arcsec, obs.fov_height_arcsec) / SCALE;
    const zoom = Math.min(MAX_ZOOM, Math.max(1, (BOX_FILL * SIZE) / boxSize));

    // With the transform origin at the top-left, a point p (as a fraction of the width) ends up at
    // t + zoom * p. Solving for t puts the box centre in the middle of the view.
    const tx = 0.5 - zoom * (centreX / SIZE);
    const ty = 0.5 - zoom * (centreY / SIZE);
    stage.style.transform = `translate(${tx * 100}%, ${ty * 100}%) scale(${zoom})`;
    sunContainer.style.setProperty("--zoom", zoom);
    sunContainer.classList.add("zoomed");
    zoomed = true;

    // Sharp cut-out: at least as wide as the visible area, at up to AIA's native resolution.
    const detailScale = Math.max(AIA_NATIVE_SCALE, SCALE / zoom);
    const side = (detailScale * DETAIL_PX) / SCALE;    // cut-out width in viewBox units
    detailImg.classList.remove("ready");
    detailImg.style.left = `${((centreX - side / 2) / SIZE) * 100}%`;
    detailImg.style.top = `${((centreY - side / 2) / SIZE) * 100}%`;
    detailImg.style.width = `${(side / SIZE) * 100}%`;

    const detailParams = new URLSearchParams({
        date: midpoint(obs).toISOString(),
        imageScale: detailScale,
        layers: "[10,1,100]",
        x0: obs.pointing_x_arcsec,
        y0: -obs.pointing_y_arcsec,    // Helioviewer's y runs downwards (top-left corner is y1)
        width: DETAIL_PX, height: DETAIL_PX,
        display: true,
    });
    clearTimeout(detailTimer);
    detailTimer = setTimeout(() => {
        detailImg.src = `https://api.helioviewer.org/v2/takeScreenshot/?${detailParams}`;
    }, SETTLE_MS);
}

function resetZoom() {
    zoomed = false;
    clearTimeout(detailTimer);
    stage.style.transform = "";
    sunContainer.style.setProperty("--zoom", 1);
    sunContainer.classList.remove("zoomed");
    detailImg.classList.remove("ready");
    detailImg.removeAttribute("src");
}

async function search() {
    resetZoom();
    results.replaceChildren();
    boxes.replaceChildren();
    boxes.classList.remove("has-selection");
    details.replaceChildren(placeholder);
    selectedRect = null;
    selectedRow = null;
    rows.clear();

    if (!startDate.value || !endDate.value) {
        let li = document.createElement("li");
        li.textContent = "Add a start and end date before searching.";
        results.appendChild(li);

        return;
    }

    const startIso = `${startDate.value}T${startTime.value || "00:00"}`;
    const endIso = `${endDate.value}T${endTime.value || "00:00"}`;

    const params = new URLSearchParams({
        start: startIso,
        end: endIso,
    });
    const response = await fetch(`/observations?${params}`);

    if (!response.ok) {
        let li = document.createElement("li");
        li.textContent = `Failed to fetch results (${response.status}): ${await response.text()}`;
        results.appendChild(li);

        return;
    }

    // Before anything is selected, show the start of the range (where the timeline scrubber will start).
    clearTimeout(sunTimer);
    latestSunUrl = null;
    rangeStart = new Date(`${startIso}Z`);
    sunContainer.classList.add("loading");
    sunImg.removeAttribute("src");    // drop the previous image so it can't show while the new one loads
    sunImg.src = sunUrl(rangeStart);
    const observations = await response.json();

    if (observations.length === 0) {
        let li = document.createElement("li");
        li.textContent = "No observations found.";
        results.appendChild(li);

        return;
    }

    for (const obs of observations) {
        let rect = null;

        const pointed = obs.pointing_x_arcsec != null && obs.fov_height_arcsec != null && obs.fov_width_arcsec != null;

        // Small glyph matching what the observation looks like on the disk: a box if it has a pointing, a dot if not.
        const glyph = document.createElement("span");
        glyph.className = pointed ? "glyph" : "glyph none";
        glyph.setAttribute("aria-hidden", "true");

        let li = document.createElement("li");
        li.className = "obs";
        li.append(glyph, `${obs.start_time.slice(5, 16).replace("T", " ")} – ${obs.end_time.slice(5, 16).replace("T", " ")}`);
        results.appendChild(li);

        if (pointed) {
            rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");

            const centreX = SIZE / 2 + (obs.pointing_x_arcsec / SCALE);
            const centreY = SIZE / 2 - (obs.pointing_y_arcsec / SCALE);
            const boxWidth = obs.fov_width_arcsec / SCALE;
            const boxHeight = obs.fov_height_arcsec / SCALE;
            const top = centreY - (boxHeight / 2);
            const left = centreX - (boxWidth / 2);

            rect.setAttribute("x", left);
            rect.setAttribute("y", top);
            rect.setAttribute("width", boxWidth);
            rect.setAttribute("height", boxHeight);
            rect.classList.add("box");

            rect.addEventListener("click", () => select(obs, rect, li));
            boxes.appendChild(rect);
        }
        rows.set(li, { obs, rect });
        li.addEventListener("click", () => select(obs, rect, li));
    }
}

function showDetails(obs) {
     function addRow(list, label, value) {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.append(value);
        list.append(dt, dd);
    }

    details.replaceChildren();

    const heading = document.createElement("h2");
    const startUtc = parseUtc(obs.start_time);
    const day = startUtc.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const when = `${day}, ${startUtc.toISOString().slice(11, 16)}`;
    heading.textContent = `${obs.instrument} · ${when}`;
    details.appendChild(heading);

    const link = document.createElement("a");
    link.href = obs.data_link;
    link.textContent = "Open in archive";
    link.target = "_blank";
    link.rel = "noopener";

    const list = document.createElement("dl");
    details.appendChild(list);

    addRow(list, "Source", obs.source);
    addRow(list, "Instrument", obs.instrument);
    addRow(list, "Start", obs.start_time.replace("T", " ").replace("Z", " UTC"));
    addRow(list, "End", obs.end_time.replace("T", " ").replace("Z", " UTC"));
    addRow(list, "Duration", formatDuration(parseUtc(obs.end_time) - parseUtc(obs.start_time)));

    if (obs.pointing_x_arcsec != null && obs.pointing_y_arcsec != null) {
        addRow(list, "Pointing",
            `${obs.pointing_x_arcsec.toFixed(1)}″, ${obs.pointing_y_arcsec.toFixed(1)}″`
        );
    }
    if (obs.fov_width_arcsec != null && obs.fov_height_arcsec != null) {
        addRow(list, "Field of view",
            `${obs.fov_width_arcsec.toFixed(1)}″ by ${obs.fov_height_arcsec.toFixed(1)}″`
        );
    }

    addRow(list, "Observables", obs.observable.join(", "));
    addRow(list, "Data", link);

    if (isPointed(obs)) {
        const zoomButton = document.createElement("button");
        zoomButton.className = "secondary";
        zoomButton.textContent = "Zoom to observation";
        zoomButton.addEventListener("click", () => zoomTo(obs));
        details.appendChild(zoomButton);
    }
}

// Up and down arrows move the selection through the results list. Z zooms to it, Escape zooms out.
document.addEventListener("keydown", (event) => {
    if (event.target.tagName === "INPUT") return;    // let the arrows change dates and times

    // Escape steps back: zoomed -> zoomed out -> nothing selected.
    if (event.key === "Escape") {
        if (zoomed) resetZoom();
        else if (selectedRow) deselect();
        return;
    }
    if (event.key === "z" && selectedRow) {
        const row = rows.get(selectedRow);
        if (zoomed) resetZoom();
        else if (row) zoomTo(row.obs);
        return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;

    let next;
    if (!selectedRow) {
        next = results.querySelector("li.obs");
    } else if (event.key === "ArrowDown") {
        next = selectedRow.nextElementSibling;
    } else {
        next = selectedRow.previousElementSibling;
    }

    const row = rows.get(next);    // undefined at either end of the list
    if (!row) return;

    event.preventDefault();
    select(row.obs, row.rect, next);
    next.scrollIntoView({ block: "nearest" });
});
