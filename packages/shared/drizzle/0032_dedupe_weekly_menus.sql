-- Two concurrent plans for a week with no menu could each create one (createWeeklyMenu now
-- serialises them, and the next migration adds a unique (user_id, week_start) constraint).
-- Keep the most recently updated menu of each week and delete the others; their meals, shopping
-- items and day-log ticks go with them (ON DELETE CASCADE). The journal's meal logs are kept.
DELETE FROM "weekly_menus" AS m
USING (
  SELECT "menu_id",
    row_number() OVER (
      PARTITION BY "user_id", "week_start"
      ORDER BY "updated_at" DESC, "created_at" DESC, "menu_id"
    ) AS rn
  FROM "weekly_menus"
) AS ranked
WHERE m."menu_id" = ranked."menu_id" AND ranked.rn > 1;
