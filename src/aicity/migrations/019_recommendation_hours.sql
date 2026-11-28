-- 019: course recommendations keep their hours. A proposal may say how many hours a
-- course takes; fs_recommendations.hours stores that number so it isn't lost when
-- the proposal is accepted. NULL means no hours were given, which includes every
-- recommendation made before this. The range is the one proposals are checked
-- against: 0.25 to 500.

ALTER TABLE fs_recommendations ADD COLUMN hours REAL
    CHECK (hours IS NULL OR (hours >= 0.25 AND hours <= 500));
