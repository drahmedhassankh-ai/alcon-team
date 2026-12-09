-- صلاحيات الوصول للجداول من التطبيق (الأمان الفعلي بيتحكم فيه RLS)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.reports  to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_active_employee() to authenticated;
