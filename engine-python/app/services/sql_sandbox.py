from __future__ import annotations

import threading
import time
from typing import Any

import duckdb
import pyarrow as pa
import sqlglot
from sqlglot import exp

_DUCKDB_LOCK = threading.Lock()

ALLOWED_TABLES: frozenset[str] = frozenset(
    {
        "spain_ccaa_metrics",
        "europe_macro_metrics",
        "dataset_catalog",
    }
)

_FORBIDDEN_IDENT_PREFIXES: tuple[str, ...] = (
    "read_",
    "glob",
    "http_",
    "https_",
    "s3_",
    "duckdb_",
    "pragma_",
    "sqlite_",
    "pg_",
    "information_schema",
    "getenv",
    "system",
    "copy",
    "attach",
    "install",
    "load",
    "parquet_scan",
    "csv_scan",
    "json_scan",
)

_FORBIDDEN_EXPRESSION_TYPES = tuple(
    cls
    for cls in (
        getattr(exp, "Insert", None),
        getattr(exp, "Update", None),
        getattr(exp, "Delete", None),
        getattr(exp, "Drop", None),
        getattr(exp, "Create", None),
        getattr(exp, "Alter", None),
        getattr(exp, "Command", None),
        getattr(exp, "Set", None),
        getattr(exp, "Pragma", None),
        getattr(exp, "Copy", None),
        getattr(exp, "LoadData", None),
        getattr(exp, "Attach", None),
        getattr(exp, "Detach", None),
        getattr(exp, "Use", None),
        getattr(exp, "Transaction", None),
        getattr(exp, "Commit", None),
        getattr(exp, "Rollback", None),
        getattr(exp, "ReadCSV", None),
    )
    if cls is not None
)


class SqlValidationError(ValueError):
    """Raised when user or LLM SQL fails strict AST allowlist safety verification."""


def validate_safe_sql(sql: str, max_limit: int = 200) -> str:
    """Validate SQL through sqlglot AST allowlist: single SELECT over approved views only."""
    cleaned = (sql or "").strip()
    if not cleaned:
        raise SqlValidationError("SQL query cannot be empty.")

    try:
        parsed = sqlglot.parse(cleaned, read="duckdb")
    except sqlglot.errors.ParseError as exc:
        raise SqlValidationError(f"SQL syntax error: {exc}") from exc

    if len(parsed) != 1 or parsed[0] is None:
        raise SqlValidationError("Exactly one SQL statement is permitted (multi-statement rejected).")

    root = parsed[0]
    if not isinstance(root, exp.Select):
        raise SqlValidationError(f"Only SELECT statements are permitted (rejected {type(root).__name__}).")

    cte_names: set[str] = set()
    for cte in root.find_all(exp.CTE):
        alias = cte.alias_or_name
        if alias:
            cte_names.add(alias.lower())

    for node in root.walk():
        if _FORBIDDEN_EXPRESSION_TYPES and isinstance(node, _FORBIDDEN_EXPRESSION_TYPES):
            raise SqlValidationError(f"Forbidden SQL construct: {type(node).__name__}.")

        if isinstance(node, exp.Table):
            if node.db or node.catalog:
                raise SqlValidationError("Cross-database or schema-qualified table access is forbidden.")
            tbl_name = (node.name or "").strip().lower()
            if not tbl_name:
                raise SqlValidationError("Table function or unnamed table reference is forbidden.")
            if any(tbl_name.startswith(pref) or tbl_name == pref for pref in _FORBIDDEN_IDENT_PREFIXES):
                raise SqlValidationError(f"Forbidden system or file relation: {tbl_name}.")
            if tbl_name not in ALLOWED_TABLES and tbl_name not in cte_names:
                raise SqlValidationError(
                    f"Unknown or unapproved table '{node.name}'. Allowed views: {', '.join(sorted(ALLOWED_TABLES))}."
                )

        if isinstance(node, exp.Anonymous):
            fn_name = (node.name or "").strip().lower()
            if any(fn_name.startswith(pref) or fn_name == pref for pref in _FORBIDDEN_IDENT_PREFIXES):
                raise SqlValidationError(f"Forbidden SQL function call: {fn_name}().")

        if isinstance(node, exp.Func):
            sql_name = (node.sql_name() or "").strip().lower()
            if any(sql_name.startswith(pref) or sql_name == pref for pref in _FORBIDDEN_IDENT_PREFIXES):
                raise SqlValidationError(f"Forbidden SQL function call: {sql_name}().")

    # Enforce strict LIMIT <= max_limit on outermost SELECT
    limit_node = root.args.get("limit")
    if limit_node is None:
        root.set("limit", exp.Limit(expression=exp.Literal.number(100)))
    elif isinstance(limit_node, exp.Limit) and isinstance(limit_node.expression, exp.Literal):
        try:
            requested = int(limit_node.expression.this)
            if requested > max_limit or requested <= 0:
                limit_node.set("expression", exp.Literal.number(max_limit))
        except ValueError:
            limit_node.set("expression", exp.Literal.number(max_limit))
    else:
        root.set("limit", exp.Limit(expression=exp.Literal.number(max_limit)))

    return root.sql(dialect="duckdb")


def execute_sandboxed_duckdb(
    sql: str,
    tables: dict[str, pa.Table],
    timeout_sec: float = 3.0,
) -> tuple[str, list[str], list[dict[str, Any]], float]:
    """Validate SQL via AST then execute inside locked in-memory DuckDB under concurrency guard."""
    safe_sql = validate_safe_sql(sql)

    with _DUCKDB_LOCK:
        t0 = time.perf_counter()
        con = duckdb.connect(database=":memory:")
        timer = threading.Timer(timeout_sec, con.interrupt)
        try:
            for name, arrow_tbl in tables.items():
                if name in ALLOWED_TABLES:
                    con.register(name, arrow_tbl)
            con.execute("SET memory_limit = '256MB';")
            con.execute("SET threads = 1;")
            con.execute("SET enable_external_access = false;")
            con.execute("SET lock_configuration = true;")

            timer.start()
            cursor = con.execute(safe_sql)
            cols = [desc[0] for desc in (cursor.description or [])]
            raw_rows = cursor.fetchall()
            rows: list[dict[str, Any]] = []
            for row in raw_rows:
                item: dict[str, Any] = {}
                for idx, col in enumerate(cols):
                    val = row[idx]
                    item[col] = round(val, 4) if isinstance(val, float) else val
                rows.append(item)
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            return safe_sql, cols, rows, elapsed_ms
        finally:
            timer.cancel()
            con.close()
