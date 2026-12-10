-- ============================================================
-- 合格实绩出愿期：增加一个手动选项「过往」（早期合格、后来补录的记录，不统计）。合并前在 Supabase SQL Editor 执行；可重复执行。
-- ============================================================
alter table public.admission_results drop constraint if exists admission_results_apply_term_chk;
alter table public.admission_results add constraint admission_results_apply_term_chk check (apply_term is null or apply_term = '过往' or apply_term ~ '^[0-9]{4}[夏冬]$');

-- ── 回滚（先把「过往」的记录清空，否则加不回旧约束）──
-- update public.admission_results set apply_term = null where apply_term = '过往';
-- alter table public.admission_results drop constraint if exists admission_results_apply_term_chk;
-- alter table public.admission_results add constraint admission_results_apply_term_chk check (apply_term is null or apply_term ~ '^[0-9]{4}[夏冬]$');
