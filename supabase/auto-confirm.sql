-- تأكيد إيميل أي حساب جديد أوتوماتيك (بدل رسائل التأكيد)
create or replace function public.auto_confirm_email() returns trigger
language plpgsql security definer set search_path = auth as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;

drop trigger if exists auto_confirm_email on auth.users;
create trigger auto_confirm_email before insert on auth.users
  for each row execute function public.auto_confirm_email();
