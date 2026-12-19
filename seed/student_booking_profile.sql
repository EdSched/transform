-- ============================================================
-- 学生预约资料：学生在「面谈预约」页单独保存的基本资料（出愿期间 / 日语英语成绩 / 考学进度 7 项）
-- 一人一行，内容放 jsonb（内容同前端 saveStudentInfo() 的对象，去掉 ts / name）。不往 students 表加列。
--
-- 执行顺序：先跑本 SQL，再合并 / 部署新版前端（SQL 执行前「仅保存资料」会失败）。
--   ① 检查  ② 建表  ③ 开 RLS + 规则  ④ 验收  ⑤ 回滚
-- 谁能做什么：
--   学生：读 / 新增 / 修改自己的行（student_id = current_student_id()），不能删
--   管理员、能看该学生文书的老师：只读
--   匿名：什么都做不了
-- ============================================================

-- ① 检查（只读）：函数在不在、表有没有遗留规则
select proname from pg_proc where proname in ('is_admin', 'current_student_id', 'current_teacher_id', 'can_view_student_docs') order by 1;
select * from pg_policies where tablename = 'student_booking_profile';

-- ② 建表
begin;
create table if not exists public.student_booking_profile (
  student_id text primary key,            -- 对应 students.id
  info       jsonb not null default '{}', -- examPeriod / specialtyStatus / targetSchool / contactProf / planStatus / applicationStatus / writtenExam / interviewStatus / lang{…}
  updated_at timestamptz not null default now()
);
commit;

-- ③ RLS（可重复执行：先清掉这张表现有的全部规则）
begin;
alter table public.student_booking_profile enable row level security;

do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'student_booking_profile' loop
    execute format('drop policy if exists %I on public.student_booking_profile', r.policyname);
  end loop;
end $$;

create policy sbp_student_select on public.student_booking_profile for select to authenticated
  using (student_id = public.current_student_id());
create policy sbp_student_insert on public.student_booking_profile for insert to authenticated
  with check (student_id = public.current_student_id());
create policy sbp_student_update on public.student_booking_profile for update to authenticated
  using (student_id = public.current_student_id())
  with check (student_id = public.current_student_id());

create policy sbp_staff_select on public.student_booking_profile for select to authenticated
  using (coalesce(public.is_admin(), false) or (public.current_teacher_id() is not null and public.can_view_student_docs(student_id)));
commit;

-- ④ 验收（只读）
-- 应有 4 条规则（学生 select / insert / update + 员工 select），没有 delete，没有 public all
select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'student_booking_profile' order by policyname;
-- relrowsecurity 应为 true
select relname, relrowsecurity from pg_class where oid = 'public.student_booking_profile'::regclass;

-- ⑤ 整体回滚（表里只有学生保存的资料副本，预约记录不受影响）
-- drop table if exists public.student_booking_profile;
