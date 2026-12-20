-- VIP 预约资格校验（数据库端）
-- 学生本人提交 type='vip' 的预约时：必须有剩余 VIP 课时，且 assigned_teacher 是其 vip_teachers 之一。
-- 只拦学生本人（Auth 邮箱 @student.local）和匿名；管理员、老师代约/补录不受影响。其他类型预约不受影响。
--
-- 执行前先确认 vip_teachers 的类型（应为 ARRAY / text[]，若是 jsonb 先告诉我）：
--   select data_type, udt_name from information_schema.columns
--   where table_schema='public' and table_name='students' and column_name in ('vip_teachers','vip_hours_total','vip_hours_used');

create or replace function public.bookings_guard_vip_eligibility()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := coalesce(auth.jwt() ->> 'email', '');
  v_role  text := coalesce(auth.role(), '');
  s record;
begin
  if new.type is distinct from 'vip' then return new; end if;
  -- 只管学生本人 / 匿名；老师、管理员走各自的策略
  if not (v_email like '%@student.local' or v_role = 'anon') then return new; end if;

  if new.student_id is null then
    raise exception 'VIP预约需要登录后提交' using errcode = 'P0001';
  end if;
  select * into s from public.students where id::text = new.student_id::text;
  if not found then
    raise exception '找不到学生档案' using errcode = 'P0001';
  end if;
  if s.is_vip_course is distinct from 'VIP' and s.is_vip_course is distinct from '大课+VIP' then
    raise exception '该学生没有 VIP 课程资格' using errcode = 'P0001';
  end if;
  if coalesce(s.vip_hours_total::numeric, 0) - coalesce(s.vip_hours_used::numeric, 0) <= 0 then
    raise exception 'VIP 课时已用完，暂时不能预约，请联系顾问老师续课' using errcode = 'P0001';
  end if;
  if new.assigned_teacher is null or not (new.assigned_teacher = any (coalesce(s.vip_teachers, '{}'))) then
    raise exception '该老师不是你的 VIP 指导老师' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists bookings_guard_vip_eligibility on public.bookings;
create trigger bookings_guard_vip_eligibility
  before insert on public.bookings
  for each row execute function public.bookings_guard_vip_eligibility();

-- ═══ 回滚 ═══
-- drop trigger if exists bookings_guard_vip_eligibility on public.bookings;
-- drop function if exists public.bookings_guard_vip_eligibility();
