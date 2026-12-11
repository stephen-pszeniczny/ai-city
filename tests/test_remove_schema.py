"""Tests for migration 021: marks for removed payments and undone statement imports.

Every database is temporary and every value invented.
"""

import sqlite3

import pytest

from aicity.db import DbKind, load_migrations, migrate, open_database

STAMP = "2026-12-01T12:00:00Z"


def _old_db(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE, load_migrations()[:20])
    c.execute(
        "INSERT INTO side_work_payments (kind, company, received_on, amount_cents, currency, "
        "created_at) VALUES ('pay', 'Platform A', '2026-11-20', 10000, 'CAD', ?)",
        (STAMP,),
    )
    c.execute(
        "INSERT INTO statement_imports (first_day, last_day, kept, duplicates, skipped, "
        "spending, created_at) VALUES ('2026-11-01', '2026-11-30', 1, 0, 0, 0, ?)",
        (STAMP,),
    )
    c.execute(
        "INSERT INTO main_job_payments (paid_on, net_cents, created_at) "
        "VALUES ('2026-11-15', 200000, ?)",
        (STAMP,),
    )
    c.commit()
    return c


def test_old_rows_get_safe_defaults(tmp_path):
    c = _old_db(tmp_path)
    migrate(c, load_migrations()[:21])
    assert c.execute("SELECT archived_at, linked_by_import FROM side_work_payments").fetchone() == (
        None,
        0,
    )
    assert c.execute("SELECT undone_at, undoable FROM statement_imports").fetchone() == (None, 0)
    assert c.execute("SELECT typed_net_cents FROM main_job_payments").fetchone() == (None,)
    c.close()


def test_malformed_marks_are_refused(tmp_path):
    c = _old_db(tmp_path)
    migrate(c, load_migrations()[:21])
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE side_work_payments SET archived_at = 'yesterday'")
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE statement_imports SET undone_at = 'yesterday'")
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE statement_imports SET undoable = 2")
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE main_job_payments SET typed_net_cents = 0")
    c.close()
