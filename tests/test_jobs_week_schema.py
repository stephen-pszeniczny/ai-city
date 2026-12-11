"""Tests for migration 022: marks for undone platform checks and removed logged projects.

Every database is temporary and every value invented.
"""

import sqlite3

import pytest

from aicity.db import DbKind, load_migrations, migrate, open_database

STAMP = "2026-12-01T12:00:00Z"


def _old_db(tmp_path):
    c = open_database(tmp_path / "sample.db", DbKind.SAMPLE, load_migrations()[:21])
    c.execute(
        "INSERT INTO platform_checks (platform_id, outcome, checked_at) "
        "VALUES ('platform_a', 'nothing', ?)",
        (STAMP,),
    )
    c.execute(
        "INSERT INTO job_projects (platform_id, title, status, found_on, status_at) "
        "VALUES ('platform_a', 'Example project', 'found', '2026-12-01', ?)",
        (STAMP,),
    )
    c.commit()
    return c


def test_old_rows_read_as_live(tmp_path):
    c = _old_db(tmp_path)
    migrate(c, load_migrations()[:22])
    assert c.execute("SELECT undone_at FROM platform_checks").fetchone() == (None,)
    assert c.execute("SELECT archived_at FROM job_projects").fetchone() == (None,)
    c.close()


def test_malformed_marks_are_refused(tmp_path):
    c = _old_db(tmp_path)
    migrate(c, load_migrations()[:22])
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE platform_checks SET undone_at = 'yesterday'")
    with pytest.raises(sqlite3.IntegrityError):
        c.execute("UPDATE job_projects SET archived_at = 'yesterday'")
    c.close()
