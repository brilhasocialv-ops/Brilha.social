create or replace function public.brila_is_moderator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(auth.uid() = 'f3299334-e7ad-4f09-b20a-29c65cc9d893'::uuid, false);
$function$;
