"""HTTP API over the local observation index.

Serves search results as JSON for the web interface. Run from the project root with:

    uv run uvicorn api:app --app-dir src --reload --port 8001

Interactive documentation is then at http://127.0.0.1:8001/docs.
"""

from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from base_model import ObservationType, Record
from storage import DB_PATH, init_db, search

app = FastAPI(title="SOCS")
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
db_engine = init_db(f"sqlite:///{DB_PATH}")

WEB_DIR = Path(__file__).resolve().parents[1] / "web"

class ObservationOut(BaseModel):
    """One observation as returned by the API.

    A flattened view of a `Record`: pointing and field of view become plain numbers, and
    the raw header is left out to keep responses small.

    Attributes:
        source: Archive the observation came from, e.g. "iris".
        source_observation_id: The archive's own unique ID for the observation.
        instrument: Instrument name, e.g. "IRIS".
        start_time: Start of the observation, in UTC.
        end_time: End of the observation, in UTC.
        observation_type: Pointed, full disk or Sun-as-a-star.
        pointing_x_arcsec: Helioprojective x of the field centre, or None if not pointed.
        pointing_y_arcsec: Helioprojective y of the field centre, or None if not pointed.
        fov_width_arcsec: Width of the field of view, or None if unknown.
        fov_height_arcsec: Height of the field of view, or None if unknown.
        observable: Spectral lines, wavelengths or channels observed.
        data_link: URL of the observation in its home archive.
    """

    source: str
    source_observation_id: str
    instrument: str
    start_time: datetime
    end_time: datetime
    observation_type: ObservationType
    pointing_x_arcsec: float | None = None
    pointing_y_arcsec: float | None = None
    fov_width_arcsec: float | None = None
    fov_height_arcsec: float | None = None
    observable: list[str]
    data_link: str


def _to_out(record: Record) -> ObservationOut:
    """Convert a stored record into its API representation.

    Args:
        record: The record to convert.

    Returns:
        The record's API form, with pointing and field of view flattened and left as None
        where the record has none.
    """
    p = record.pointing_coords
    fov = record.fov

    return ObservationOut(
        source=record.source,
        source_observation_id=record.source_observation_id,
        instrument=record.instrument,
        start_time=record.start_time,
        end_time=record.end_time,
        observation_type=record.observation_type,
        pointing_x_arcsec=p.x_arcsec if p is not None else None,
        pointing_y_arcsec=p.y_arcsec if p is not None else None,
        fov_width_arcsec=fov.width_arcsec if fov is not None else None,
        fov_height_arcsec=fov.height_arcsec if fov is not None else None,
        observable=record.observable,
        data_link=record.data_link,
    )


def _to_utc(dt: datetime) -> datetime:
    """Return a datetime as timezone-aware UTC.

    Naive datetimes are assumed to already be UTC; aware ones are converted.

    Args:
        dt: The datetime to normalise.

    Returns:
        The same moment, with tzinfo set to UTC.
    """
    return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).astimezone(UTC)


@app.get("/observations")
def list_observations(
    start: datetime,
    end: datetime,
    source: Annotated[list[str] | None, Query()] = None,
    include_calibration: bool = False,
) -> list[ObservationOut]:
    """Search for observations that overlap a time range.

    Times without a timezone are treated as UTC. Calibration observations are left out
    unless asked for. Results are ordered by start time, and an empty list means nothing
    matched.

    Args:
        start: Start of the range, as ISO 8601.
        end: End of the range, as ISO 8601.
        source: Sources to include, repeatable (e.g. `?source=iris`). All sources if omitted.
        include_calibration: Whether to include calibration observations.

    Returns:
        Every matching observation, ordered by start time.
    """
    records = search(
        db_engine,
        _to_utc(start),
        _to_utc(end),
        sources=source,
        include_calibration=include_calibration,
    )

    return [_to_out(record) for record in records]


app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")