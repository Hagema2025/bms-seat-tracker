"""Compatibility entry point; use `python -m seat_tracker` for new setups."""
from seat_tracker.__main__ import run

if __name__ == "__main__":
    raise SystemExit(run())
