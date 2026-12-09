-- ============================================================
-- 合格实绩：出愿季（夏季 / 冬季）。合并 PR 之前在 Supabase SQL Editor 执行；可重复执行；不改任何读写规则。
-- ============================================================
alter table public.admission_results add column if not exists apply_season text;   -- '夏季' / '冬季' / null
alter table public.admission_results drop constraint if exists admission_results_apply_season_chk;
alter table public.admission_results add constraint admission_results_apply_season_chk check (apply_season is null or apply_season in ('夏季','冬季'));

-- ── 回滚 ──
-- alter table public.admission_results drop constraint if exists admission_results_apply_season_chk;
-- alter table public.admission_results drop column if exists apply_season;
