-- ════════════════════════════════════════════════════════════════
--  FALCON Team — قاعدة البيانات والصلاحيات
--  شغّل الملف ده مرة واحدة في Supabase ← SQL Editor ← New query ← Run
-- ════════════════════════════════════════════════════════════════

-- 1) الموظفين
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  phone       text,
  email       text,
  role        text not null default 'pending'
              check (role in ('pending','admin','bd','telesales','social','design')),
  active      boolean not null default false,
  created_at  timestamptz not null default now()
);

-- 2) التقارير اليومية (تقرير واحد لكل موظف في اليوم)
create table if not exists public.reports (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles(id) on delete cascade,
  report_date      date not null,
  role             text not null,
  data             jsonb not null default '{}'::jsonb,
  notes            text,
  photos           text[] not null default '{}',
  status           text not null default 'submitted'
                   check (status in ('submitted','approved','needs_edit')),
  manager_comment  text,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (user_id, report_date)
);
create index if not exists reports_date_idx on public.reports (report_date);

-- 3) دوال مساعدة
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and active);
$$;

create or replace function public.is_active_employee() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active
                 and role in ('bd','telesales','social','design'));
$$;

-- 4) إنشاء ملف الموظف تلقائياً عند التسجيل
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone, email)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.raw_user_meta_data->>'phone',
          new.email);
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5) حماية: الموظف ميقدرش يغيّر وظيفته أو يفعّل نفسه
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role   := old.role;
    new.active := old.active;
    new.email  := old.email;
  end if;
  return new;
end $$;

drop trigger if exists guard_profile on public.profiles;
create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- 6) حماية: الموظف ميقدرش يعتمد تقريره أو يعدّل تقرير معتمد
create or replace function public.guard_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is null or public.is_admin() then
    if tg_op = 'UPDATE' and new.status is distinct from old.status and new.status <> 'submitted' then
      new.reviewed_at := now();
    end if;
    return new;
  end if;

  new.user_id := auth.uid();
  new.role    := (select role from profiles where id = auth.uid());
  if tg_op = 'INSERT' then
    new.status := 'submitted';
    new.manager_comment := null;
    new.reviewed_at := null;
    if new.report_date > current_date + 1 then
      raise exception 'لا يمكن رفع تقرير لتاريخ مستقبلي';
    end if;
  else
    if old.status = 'approved' then
      raise exception 'التقرير معتمد ولا يمكن تعديله';
    end if;
    new.status          := 'submitted';
    new.report_date     := old.report_date;
    new.manager_comment := old.manager_comment;
    new.reviewed_at     := old.reviewed_at;
  end if;
  return new;
end $$;

drop trigger if exists guard_report on public.reports;
create trigger guard_report before insert or update on public.reports
  for each row execute function public.guard_report();

-- 7) صلاحيات الصفوف (RLS)
alter table public.profiles enable row level security;
alter table public.reports  enable row level security;

drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles update" on public.profiles;
drop policy if exists "profiles delete" on public.profiles;
create policy "profiles read"   on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "profiles update" on public.profiles for update to authenticated using (id = auth.uid() or public.is_admin());
create policy "profiles delete" on public.profiles for delete to authenticated using (public.is_admin());

drop policy if exists "reports read"   on public.reports;
drop policy if exists "reports insert" on public.reports;
drop policy if exists "reports update" on public.reports;
drop policy if exists "reports delete" on public.reports;
create policy "reports read"   on public.reports for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "reports insert" on public.reports for insert to authenticated with check (user_id = auth.uid() and public.is_active_employee());
create policy "reports update" on public.reports for update to authenticated using ((user_id = auth.uid() and public.is_active_employee()) or public.is_admin());
create policy "reports delete" on public.reports for delete to authenticated using (public.is_admin());

-- 8) تخزين الصور (خاص — مش متاح للعامة)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "photos insert" on storage.objects;
drop policy if exists "photos read"   on storage.objects;
drop policy if exists "photos delete" on storage.objects;
create policy "photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'report-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos read" on storage.objects for select to authenticated
  using (bucket_id = 'report-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'report-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
-- صلاحيات الوصول للجداول من التطبيق (الأمان الفعلي بيتحكم فيه RLS)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.reports  to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_employee() to authenticated;
