-- بعد ما تعمل حسابك من التطبيق، شغّل السطر ده (حط إيميلك) عشان تبقى المدير:
update public.profiles
set role = 'admin', active = true
where email = lower('your-email@example.com');
