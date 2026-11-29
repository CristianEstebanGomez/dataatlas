from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import get_settings  # noqa: E402
from app.services.ingest_pipeline import run_full_ingestion  # noqa: E402


def main() -> None:
    settings = get_settings()
    summary = run_full_ingestion(settings.data_dir, scope="all", include_geojson=True)
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
