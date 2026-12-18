-- 学生「正式上课日」：手动设定的出席起算日（可空；空 = 按报名日 signup_date 推导）
-- 在 Supabase SQL Editor 执行。权限沿用 students 表现有策略，不需要另外开。
alter table public.students add column if not exists formal_start_date date;

-- 回滚：
-- alter table public.students drop column if exists formal_start_date;
