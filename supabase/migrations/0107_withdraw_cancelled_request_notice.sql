-- A plan request the customer cancels (the button, or "change plan" replacing it) takes its "novo pedido" notice with it: the inbox rows of the
-- professional and every partner, and the pushes not sent yet. A push already delivered to a phone cannot be recalled, and stays as the record
-- it is. Notices of a request that was accepted or rejected are kept. The key of a notice is recreq:<request>:<user> (request_recurrence).

create function public.withdraw_request_notice(p_request uuid)
returns integer language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare removed integer;
begin
  delete from public.notification_outbox where event_key like format('push:recreq:%s:%%', p_request) and status in ('pending', 'failed');
  delete from public.notifications where event_key like format('recreq:%s:%%', p_request);
  get diagnostics removed = row_count;

  return removed;
end;
$$;

create function public.withdraw_cancelled_request_notice()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.withdraw_request_notice(new.id);
  return new;
end;
$$;

create trigger recurrence_requests_withdraw_notice after update of status on public.recurrence_requests
for each row when (old.status = 'pending' and new.status = 'cancelled') execute function public.withdraw_cancelled_request_notice();

-- The same for every request cancelled before this existed. Returns how many inbox rows went.
create function public.withdraw_cancelled_request_notices()
returns integer language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(sum(public.withdraw_request_notice(r.id)), 0)::int from public.recurrence_requests r where r.status = 'cancelled';
$$;

revoke all on function public.withdraw_request_notice(uuid), public.withdraw_cancelled_request_notice(), public.withdraw_cancelled_request_notices() from public, anon, authenticated;

select public.withdraw_cancelled_request_notices();
