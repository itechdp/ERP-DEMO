# Database updates: Heat Treatment and Job Work (December 2026)

Run each file from `supabase/migrations/` in the Supabase SQL editor, in number order, before using the feature. All of them are safe to run twice.

| File | Needed for | Run after |
|---|---|---|
| `137_heat_treatment_two_cycles.sql` | 1st and 2nd furnace cycle | 108 |
| `139_ht_job_work_edit_and_price_access.sql` | Correcting item and bags on heat-treatment-only job work | 104 |
| `140_nalco_card_access.sql` | NALCO price card in Settings → Access Control | 81 |
| `142_ht_job_work_fully_editable.sql` | Correcting material source and QC required too | 139 |
| `143_job_work_out_net_weight.sql` | Gross and crate / bag weight on a pack (no longer entered on the form) | 103 |
| `144_released_furnace_is_free.sql` | Loading a furnace again after an early release | 137 |
| `145_job_work_out_crates_weight.sql` | Empty Crates Weight and net weight on Job Work Out | 57 |

Do not run `137` again after `144`: it puts back the old "already in use" check. If you do, run `144` once more.

## Test data

- `supabase/seed_test_heat_treatment.sql` adds two test job cards waiting at Heat Treatment.
- `supabase/cleanup/05_delete_test_heat_treatment.sql` removes them and everything recorded against them.
