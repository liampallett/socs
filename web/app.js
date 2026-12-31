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
const sunContainer = sunImg.parentElement;

// The container stays in "loading" (image and boxes hidden) until the new image has arrived.
sunImg.addEventListener("load", () => sunContainer.classList.remove("loading"));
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

    selectedRect = rect;
    selectedRow = li;
    showDetails(obs);
}

async function search() {
    results.replaceChildren();
    boxes.replaceChildren();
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

    const a = new Date(`${startIso}Z`);
    const b = new Date(`${endIso}Z`);
    const middle = new Date((a.getTime() + b.getTime()) / 2);

    const sunParams = new URLSearchParams({
        date: middle.toISOString(),
        imageScale: SCALE,
        layers: "[10,1,100]",
        x0: 0, y0: 0,
        width: SIZE, height: SIZE,
        display: true,
    });
    sunContainer.classList.add("loading");
    sunImg.removeAttribute("src");    // drop the previous image so it can't show while the new one loads
    sunImg.src = `https://api.helioviewer.org/v2/takeScreenshot/?${sunParams}`;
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
    const startUtc = new Date(/Z$|[+-]\d\d:\d\d$/.test(obs.start_time) ? obs.start_time : `${obs.start_time}Z`);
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
}

// Up and down arrows move the selection through the results list.
document.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.target.tagName === "INPUT") return;    // let the arrows change dates and times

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
