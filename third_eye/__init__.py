"""Check whether a monthly fire-rate change survives a change of satellite.

    from third_eye import audit, read_csv
    report = audit(read_csv("months.csv"), "2024-07", region="My region")
    print(report["verdict"], report["sentence"])

The correction and its error are learned from your own overlap months. Nothing is inherited from
California, British Columbia or any other place. Standard library only.
"""
from .core import Month, audit, read_csv

__all__ = ["Month", "audit", "read_csv"]
__version__ = "0.1.0"
