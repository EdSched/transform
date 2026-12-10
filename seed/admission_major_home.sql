-- 出愿专业「归属本校专业」：admission_majors 加 home_majors 列 + 修改记录表
-- 在 Supabase SQL Editor 执行。不动 admission_schools、不改现有 RLS。
alter table admission_majors add column if not exists home_majors text[];

create table if not exists admission_major_home_log (
  id bigserial primary key,
  major_key text not null,
  major_label text,
  before_majors text[],
  after_majors text[],
  changed_by text,
  changed_at timestamptz not null default now()
);
alter table admission_major_home_log enable row level security;
drop policy if exists admission_major_home_log_admin on admission_major_home_log;
create policy admission_major_home_log_admin on admission_major_home_log for all using (is_admin()) with check (is_admin());

-- 验证
select key, label, home_majors from admission_majors order by sort_order;

-- 回滚
-- drop table if exists admission_major_home_log;
-- alter table admission_majors drop column if exists home_majors;
