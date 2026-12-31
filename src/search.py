"""Command-line search over the local observation index.

Prints one row per observation between two UTC times. Run from the project
root with, for example:

    uv run python src/search.py 2026-12-15 2026-12-16 --source iris

Calibration observations are hidden unless ``--include-calibration`` is given.
"""

import argparse
import sys
from datetime import UTC, datetime

from base_model import Record
from storage import DB_PATH, init_db, search

COLUMNS = [
    ("start (UTC)", 21),
    ("end (UTC)", 21),
    ("source", 8),
    ("type", 8),
    ("observable", 30),
    ("url", 20),
]


def _format_row(cells: list[str]) -> str:
    """Pad each cell to its column width and join them into one line.

    Args:
        cells: One string per entry in ``COLUMNS``, in the same order.

    Returns:
        The row as a single fixed-width string.
    """
    widths = [width for _, width in COLUMNS]
    return "".join(f"{cell:<{w}}" for cell, w in zip(cells, widths))


def _short(observable: list[str], n: int = 2) -> str:
    """Shorten an observable list to its first few entries plus a count.

    Args:
        observable: Spectral lines, wavelengths or channels observed.
        n: How many entries to show in full.

    Returns:
        E.g. ``"C II 1336, Si IV 1403 +5"``, or the whole list if it is short.
    """
    result = ", ".join(observable[:n])
    if len(observable) > n:
        result += f" +{len(observable) - n}"
    return result


def _record_to_cells(record: Record) -> list[str]:
    """Turn a record into the cell strings for one printed row.

    Args:
        record: The observation to display.

    Returns:
        One string per entry in ``COLUMNS``, in the same order.
    """
    return [
        f"{record.start_time:%Y-%m-%d %H:%M:%S}",
        f"{record.end_time:%Y-%m-%d %H:%M:%S}",
        record.source,
        f"{record.observation_type.value}",
        _short(record.observable),
        record.data_link,
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Search over solar observations from the local index."
    )

    parser.add_argument("start")
    parser.add_argument("end")
    parser.add_argument("--source", action="append")
    parser.add_argument("--include-calibration", action="store_true")

    args = parser.parse_args()

    start = datetime.fromisoformat(args.start).replace(tzinfo=UTC)
    end = datetime.fromisoformat(args.end).replace(tzinfo=UTC)

    if not DB_PATH.exists():
        print(
            "Database does not yet exist. Run uv run python src/runner.py first to populate the local cache."
        )
        sys.exit(1)

    engine = init_db(f"sqlite:///{DB_PATH}")
    records = search(
        engine,
        start,
        end,
        sources=args.source,
        include_calibration=args.include_calibration,
    )

    if not records:
        print(f"No observations between {start} and {end}")
        sys.exit(0)

    print(_format_row([name for name, _ in COLUMNS]))
    for record in records:
        print(_format_row(_record_to_cells(record)))
    print(f"{len(records)} observation(s)")
