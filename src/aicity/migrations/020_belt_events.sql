-- 020: belt events. One row each time a real event sends a data rocket across the belt.
-- Only the route and the time are kept: never a title, pay, platform or any text from the
-- record that caused it. Routes: career>jobs (a resume change approved in Flight School),
-- jobs>finance (a project added in Opportunity Office).
-- at is a UTC stamp like 2026-12-03T15:00:00Z.

CREATE TABLE belt_events (id INTEGER PRIMARY KEY, route TEXT NOT NULL CHECK (route IN ('career>jobs','jobs>finance')), at TEXT NOT NULL);
