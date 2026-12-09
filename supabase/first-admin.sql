-- يخلّي أول حساب اتعمل في التطبيق هو المدير
update public.profiles
set role = 'admin', active = true
where id = (select id from public.profiles order by created_at asc limit 1);

select full_name, email, role, active from public.profiles;
