-- ============================================================
-- 144 · A released furnace is free from the time it was released
-- ============================================================
-- Releasing a batch early sets released_at but keeps the planned end (ends_at), and the "already in use" check looked at the planned end only:
-- the furnace showed as Free, yet nothing could be loaded into it until the old end time. The check now ends a released batch when it was
-- released (to the minute, as the form's times are). Needs 137. Safe to run twice.

do $$ begin
  perform _patch_fn('save_furnace_batch',
    $f$and started_at < p_end and ends_at > p_start$f$,
    $f$and started_at < p_end and least(ends_at, coalesce(date_trunc('minute', released_at), ends_at)) > p_start$f$);
end $$;
