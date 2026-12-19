-- ============================================================
-- 修复：学生「仅保存资料」报 42501
--   new row violates row-level security policy for table "student_booking_profile"
-- 前端（student/student.js bkUpsertProfile）：POST /rest/v1/student_booking_profile?on_conflict=student_id
--   Prefer: resolution=merge-duplicates，写入 { student_id: students.id, info, updated_at }
--   → upsert，需要 SELECT + INSERT + UPDATE 三条策略同时具备，且 student_id 必须等于登录学生的 id。
-- 学生登录账号是 <students.id>@student.local，所以「当前学生」= 登录邮箱去掉 @student.local 的部分。
-- 原策略依赖 current_student_id()，该函数在线上若返回空 / 和 students.id 不一致，三条策略都会失败。
-- 本 SQL：不再依赖 current_student_id()，直接用登录邮箱判断；不用 using(true)；员工只读权限原样保留。
--
-- 执行顺序：① 检查 → ② 修复 → ③ 验收。由 Sensis 在 Supabase SQL Editor 执行。
-- ============================================================

-- ① 检查（只读）：看现有策略、表结构、函数
select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'student_booking_profile' order by policyname;
select column_name, data_type from information_schema.columns where table_name = 'student_booking_profile' order by ordinal_position;
select proname from pg_proc where proname in ('is_admin','current_student_id','current_teacher_id','can_view_student_docs') order by 1;

-- ② 修复
begin;

-- 当前登录学生的 id（登录邮箱 <id>@student.local）；非学生账号返回 null
create or replace function public.sbp_my_student_id() returns text
language sql stable security invoker as $$
  select case when lower(coalesce(auth.jwt() ->> 'email', '')) like '%@student.local'
              then substring(auth.jwt() ->> 'email' from '^(.*)@student\.local$')
         end
$$;
grant execute on function public.sbp_my_student_id() to authenticated;

alter table public.student_booking_profile enable row level security;

-- 清掉这张表现有的全部策略（含遗留宽松策略），再重建
do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'student_booking_profile' loop
    execute format('drop policy if exists %I on public.student_booking_profile', r.policyname);
  end loop;
end $$;

-- 学生：只能读 / 新增 / 修改自己的行（upsert 三条齐全），不能删
create policy sbp_student_select on public.student_booking_profile for select to authenticated
  using (student_id::text = public.sbp_my_student_id() or student_id::text = public.current_student_id()::text);
create policy sbp_student_insert on public.student_booking_profile for insert to authenticated
  with check (student_id::text = public.sbp_my_student_id() or student_id::text = public.current_student_id()::text);
create policy sbp_student_update on public.student_booking_profile for update to authenticated
  using (student_id::text = public.sbp_my_student_id() or student_id::text = public.current_student_id()::text)
  with check (student_id::text = public.sbp_my_student_id() or student_id::text = public.current_student_id()::text);

-- 管理员 / 能看该学生文书的老师：只读（与原来一致）
create policy sbp_staff_select on public.student_booking_profile for select to authenticated
  using (coalesce(public.is_admin(), false) or (public.current_teacher_id() is not null and public.can_view_student_docs(student_id)));

commit;

-- ③ 验收（只读）：应有 4 条策略（学生 select/insert/update + 员工 select），无 delete、无 public all
select policyname, cmd, roles from pg_policies where tablename = 'student_booking_profile' order by policyname;

-- 回滚（恢复到 seed/student_booking_profile.sql 的原策略：重新执行该文件的 ③ 即可）
-- drop function if exists public.sbp_my_student_id();
