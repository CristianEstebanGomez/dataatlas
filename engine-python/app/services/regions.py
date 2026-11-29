from __future__ import annotations

import unicodedata

# Canonical Spanish Autonomous Communities & Autonomous Cities (GISCO NUTS-2 codes)
SPAIN_CCAA: dict[str, dict[str, object]] = {
    "ES11": {"name": "Galicia", "lat": 42.57, "lon": -7.91, "aliases": ("galicia",)},
    "ES12": {"name": "Asturias", "lat": 43.36, "lon": -5.85, "aliases": ("asturias", "principado de asturias")},
    "ES13": {"name": "Cantabria", "lat": 43.18, "lon": -3.98, "aliases": ("cantabria",)},
    "ES21": {"name": "País Vasco", "lat": 42.98, "lon": -2.62, "aliases": ("pais vasco", "euskadi")},
    "ES22": {"name": "Navarra", "lat": 42.69, "lon": -1.67, "aliases": ("navarra", "comunidad foral de navarra")},
    "ES23": {"name": "La Rioja", "lat": 42.28, "lon": -2.51, "aliases": ("rioja", "la rioja")},
    "ES24": {"name": "Aragón", "lat": 41.59, "lon": -0.90, "aliases": ("aragon",)},
    "ES30": {"name": "Madrid", "lat": 40.42, "lon": -3.70, "aliases": ("madrid", "comunidad de madrid")},
    "ES41": {"name": "Castilla y León", "lat": 41.83, "lon": -4.72, "aliases": ("castilla y leon",)},
    "ES42": {
        "name": "Castilla-La Mancha",
        "lat": 39.28,
        "lon": -3.09,
        "aliases": ("castilla-la mancha", "castilla - la mancha", "castilla la mancha"),
    },
    "ES43": {"name": "Extremadura", "lat": 39.15, "lon": -6.15, "aliases": ("extremadura",)},
    "ES51": {"name": "Cataluña", "lat": 41.59, "lon": 1.52, "aliases": ("cataluna", "catalunya")},
    "ES52": {
        "name": "Comunitat Valenciana",
        "lat": 39.48,
        "lon": -0.75,
        "aliases": ("comunitat valenciana", "comunidad valenciana", "valencia"),
    },
    "ES53": {"name": "Illes Balears", "lat": 39.69, "lon": 3.01, "aliases": ("balears", "illes balears", "baleares")},
    "ES61": {"name": "Andalucía", "lat": 37.54, "lon": -4.72, "aliases": ("andalucia",)},
    "ES62": {"name": "Región de Murcia", "lat": 38.00, "lon": -1.45, "aliases": ("murcia", "region de murcia")},
    "ES63": {"name": "Ceuta", "lat": 35.89, "lon": -5.31, "aliases": ("ceuta",)},
    "ES64": {"name": "Melilla", "lat": 35.29, "lon": -2.94, "aliases": ("melilla",)},
    "ES70": {"name": "Canarias", "lat": 28.29, "lon": -15.65, "aliases": ("canarias", "islas canarias")},
}

EUROPE_COUNTRIES: dict[str, dict[str, object]] = {
    "ES": {"name": "España", "wb": "ESP", "lat": 40.42, "lon": -3.70},
    "DE": {"name": "Alemania", "wb": "DEU", "lat": 51.16, "lon": 10.45},
    "FR": {"name": "Francia", "wb": "FRA", "lat": 46.22, "lon": 2.21},
    "IT": {"name": "Italia", "wb": "ITA", "lat": 41.87, "lon": 12.56},
    "PT": {"name": "Portugal", "wb": "PRT", "lat": 39.39, "lon": -8.22},
    "NL": {"name": "Países Bajos", "wb": "NLD", "lat": 52.13, "lon": 5.29},
    "BE": {"name": "Bélgica", "wb": "BEL", "lat": 50.50, "lon": 4.47},
    "AT": {"name": "Austria", "wb": "AUT", "lat": 47.51, "lon": 14.55},
    "PL": {"name": "Polonia", "wb": "POL", "lat": 51.91, "lon": 19.14},
    "SE": {"name": "Suecia", "wb": "SWE", "lat": 60.12, "lon": 18.64},
    "IE": {"name": "Irlanda", "wb": "IRL", "lat": 53.41, "lon": -8.24},
    "DK": {"name": "Dinamarca", "wb": "DNK", "lat": 56.26, "lon": 9.50},
    "FI": {"name": "Finlandia", "wb": "FIN", "lat": 61.92, "lon": 25.74},
    "EL": {"name": "Grecia", "wb": "GRC", "lat": 39.07, "lon": 21.82},
    "CZ": {"name": "Chequia", "wb": "CZE", "lat": 49.81, "lon": 15.47},
    "RO": {"name": "Rumanía", "wb": "ROU", "lat": 45.94, "lon": 24.96},
}


def strip_accents(value: str) -> str:
    nfkd = unicodedata.normalize("NFKD", value)
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def match_ine_region(series_name: str) -> tuple[str, str] | None:
    """Resolve an INE series title segment to canonical (region_code, region_name)."""
    norm = strip_accents(series_name)
    if "total nacional" in norm or norm.startswith("nacional.") or ". nacional." in norm:
        return ("ES00", "España (Nacional)")

    # Sort by longest alias first so 'castilla-la mancha' matches before shorter partial strings
    candidates: list[tuple[int, str, str, str]] = []
    for code, meta in SPAIN_CCAA.items():
        for alias in meta["aliases"]:  # type: ignore[attr-defined]
            candidates.append((len(alias), alias, code, str(meta["name"])))
    candidates.sort(key=lambda item: item[0], reverse=True)

    for _, alias, code, canonical in candidates:
        if alias in norm:
            return (code, canonical)
    return None
