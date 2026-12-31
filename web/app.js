const SCALE = 2.4;
const SIZE = 1024;
let selected = null;

const startDate = document.getElementById("start-date");
const startTime = document.getElementById("start-time");

const endDate = document.getElementById("end-date");
const endTime = document.getElementById("end-time");

const results = document.getElementById("results");

const sunImg = document.getElementById("sun");
const boxes = document.getElementById("boxes");
boxes.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);

const details = document.getElementById("details");
const list = document.getElementById("list");

async function search() {
    results.replaceChildren();
    boxes.replaceChildren();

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
    sunImg.src = `https://api.helioviewer.org/v2/takeScreenshot/?${sunParams}`;
    const observations = await response.json();

    if (observations.length === 0) {
        let li = document.createElement("li");
        li.textContent = "No observations found.";
        results.appendChild(li);

        return;
    }

    for (const obs of observations) {
        let li = document.createElement("li");
        li.textContent = `${obs.start_time}, ${obs.pointing_x_arcsec}, ${obs.pointing_y_arcsec}, ${obs.observable.join(", ")}`;
        results.appendChild(li);

        if (obs.pointing_x_arcsec != null && obs.fov_height_arcsec != null && obs.fov_width_arcsec != null) {
            const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");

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
            rect.setAttribute("fill", "none");
            rect.setAttribute("stroke", "cyan");
            rect.setAttribute("pointer-events", "all");
            rect.style.cursor = "pointer";

            rect.addEventListener("click", () => showDetails(obs));
            rect.addEventListener("click", () => {
                if (selected) selected.setAttribute("stroke", "cyan");   // put the old one back
                rect.setAttribute("stroke", "magenta");                    // light up this one
                selected = rect;
                showDetails(obs);
            });

            boxes.appendChild(rect);
        }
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
    heading.textContent = "Observation";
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
    addRow(list, "Observation Start", obs.start_time.replace("T", " ").replace("Z", " UTC"));
    addRow(list, "Observation End", obs.end_time.replace("T", " ").replace("Z", " UTC"));

    if (obs.pointing_x_arcsec != null && obs.pointing_y_arcsec != null) {
        addRow(list, "Pointing Co-ords",
            `${obs.pointing_x_arcsec.toFixed(1)}″, ${obs.pointing_y_arcsec.toFixed(1)}″`
        );
    }
    if (obs.fov_width_arcsec != null && obs.fov_height_arcsec != null) {
        addRow(list, "FOV",
            `${obs.fov_width_arcsec.toFixed(1)}″ by ${obs.fov_height_arcsec.toFixed(1)}″`
        );
    }

    addRow(list, "Observable", obs.observable.join(", "));
    addRow(list, "Data Link", link);
}