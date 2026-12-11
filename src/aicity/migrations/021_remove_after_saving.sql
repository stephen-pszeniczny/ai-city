-- 021: Take back a saved payment, bonus or statement import. Nothing is deleted:
-- rows are marked, and every list and total leaves marked rows out.
--
-- side_work_payments.archived_at: a payment or bonus the owner removed.
-- side_work_payments.linked_by_import: a hand-typed payment that a statement deposit
--   later confirmed (undoing the import unlinks it instead of removing it).
-- main_job_payments.typed_net_cents: the net the owner typed before a deposit
--   overwrote it, so undoing the import can put it back.
-- statement_imports.undone_at: an import that was undone.
-- statement_imports.undoable: set only for imports made from now on (older ones can't
--   tell pay the import created from pay it only confirmed).

ALTER TABLE side_work_payments
    ADD COLUMN archived_at TEXT
    CHECK (archived_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%SZ', archived_at) IS archived_at);
ALTER TABLE side_work_payments
    ADD COLUMN linked_by_import INTEGER NOT NULL DEFAULT 0 CHECK (linked_by_import IN (0, 1));
ALTER TABLE main_job_payments
    ADD COLUMN typed_net_cents INTEGER
    CHECK (typed_net_cents IS NULL OR typed_net_cents BETWEEN 1 AND 100000000);
ALTER TABLE statement_imports
    ADD COLUMN undone_at TEXT
    CHECK (undone_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%SZ', undone_at) IS undone_at);
ALTER TABLE statement_imports
    ADD COLUMN undoable INTEGER NOT NULL DEFAULT 0 CHECK (undoable IN (0, 1));
