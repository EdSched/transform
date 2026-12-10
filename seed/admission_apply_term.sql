-- ============================================================
-- 合格实绩：出愿期 apply_term（如 '2025冬' '2026夏'）。合并之前在 Supabase SQL Editor 执行；可重复执行；不改任何读写规则（RLS）。
-- 与「年度」(era) 并存，互不替换。旧的 apply_season 列（如果之前执行过）不再使用，也不会被删除。
-- ============================================================
alter table public.admission_results add column if not exists apply_term text;
alter table public.admission_results drop constraint if exists admission_results_apply_term_chk;
alter table public.admission_results add constraint admission_results_apply_term_chk check (apply_term is null or apply_term ~ '^[0-9]{4}[夏冬]$');

-- ── 回滚 ──
-- alter table public.admission_results drop constraint if exists admission_results_apply_term_chk;
-- alter table public.admission_results drop column if exists apply_term;
