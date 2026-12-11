-- 022: Opportunity Office's weekly check. Nothing is deleted: a check that was undone
-- (Open pressed by mistake) and a logged project that was removed right after logging
-- are marked, and every list, count and rate leaves marked rows out.
--
-- platform_checks.undone_at: when the owner undid the check.
-- job_projects.archived_at: when the owner removed the project (only while still "found").

ALTER TABLE platform_checks
    ADD COLUMN undone_at TEXT
    CHECK (undone_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%SZ', undone_at) IS undone_at);
ALTER TABLE job_projects
    ADD COLUMN archived_at TEXT
    CHECK (archived_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%SZ', archived_at) IS archived_at);
