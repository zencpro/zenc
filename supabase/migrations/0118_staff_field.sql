-- Cliente Zenc 2b-3: the staff customer field, the name guard on joins nobody checked, the customer photo.

-- The names in a text: no accents or case, no titles, linking words or initials.
create function public.name_words(p text) returns text[]
language sql stable set search_path to '' as $$
  select coalesce(array_agg(w), array[]::text[]) from regexp_split_to_table(lower(extensions.unaccent(coalesce(p, ''))), '[^a-z]+') w
  where length(w) >= 2 and w <> all (array['dona', 'seu', 'sr', 'sra', 'srta', 'senhor', 'senhora', 'dr', 'dra', 'tia', 'tio', 'cliente', 'salao', 'da', 'de', 'do', 'das', 'dos', 'di', 'du']);
$$;
-- Whether two names share one: the same word, or one of 3 letters or more that starts the other (Mari / Marina).
create function public.names_share(p_typed text, p_account text) returns boolean
language sql stable set search_path to '' as $$
  select exists (select 1 from unnest(public.name_words(p_typed)) a, unnest(public.name_words(p_account)) b
    where a = b or (length(a) >= 3 and starts_with(b, a)) or (length(b) >= 3 and starts_with(a, b)));
$$;

-- A name really shown to a staff member for one record: what makes a join "checked". Only the functions that return the name write it.
create table public.zenc_shown (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  contact_hash bytea not null,
  shown_at timestamptz not null default clock_timestamp()
);
create index zenc_shown_record_idx on public.zenc_shown (customer_id, actor);
alter table public.zenc_shown enable row level security;
revoke all on table public.zenc_shown from public, anon, authenticated;

-- Keyed hash of a phone or e-mail (no contact is stored in the logs).
create function public.contact_hash(p_contact text) returns bytea
language sql stable security definer set search_path to '' as $$
  select extensions.hmac(convert_to(coalesce(public.normalize_br_phone(p_contact), lower(btrim(p_contact)), ''), 'UTF8'), k.key, 'sha256') from public.phone_check_key k;
$$;
-- This caller was shown that account's name for this record, with this number, within the hour.
create function public.was_shown(p_customer uuid, p_account uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.zenc_shown s join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
    where s.customer_id = p_customer and s.account_id = p_account and s.actor = auth.uid()
      and s.shown_at > clock_timestamp() - interval '1 hour' and s.contact_hash = public.contact_hash(c.phone));
$$;

drop function public.link_record(uuid, uuid, text);
CREATE OR REPLACE FUNCTION public.link_record(p_customer uuid, p_user uuid, p_by text, p_checked boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec public.customers%rowtype; mine public.customers%rowtype; shop uuid; proven boolean := false;
begin
  select shop_id into shop from public.customers where id = p_customer;
  if shop is null then return p_customer; end if;
  perform pg_advisory_xact_lock(hashtextextended('link:' || shop || ':' || p_user, 0));
  select * into rec from public.customers where id = p_customer for update;
  -- Merged away while this one waited: what stands is the account's record there.
  if not found then return coalesce((select c.id from public.customers c where c.shop_id = shop and c.user_id = p_user), p_customer); end if;
  if rec.user_id is not null or not rec.active or rec.anonymized_at is not null then return p_customer; end if;
  -- Refused once: that business and account never join by themselves again, nor that record by that number.
  if exists (select 1 from public.customer_links l where l.shop_id = shop and l.ended_reason = 'refused'
      and (l.user_id = p_user or (p_by = 'phone' and l.customer_id = rec.id and public.same_phone(l.typed_phone, rec.phone)))) then
    return p_customer;
  end if;

  -- A number is not proof of who it is: unless somebody saw the name, the typed name and the account's must share one. Nothing is said.
  if p_by = 'phone' and not p_checked and not public.names_share(rec.full_name, (select concat_ws(' ', p.full_name, p.nickname) from public.profiles p where p.user_id = p_user)) then
    return p_customer;
  end if;

  select * into mine from public.customers where shop_id = shop and user_id = p_user for update;
  if mine.id is not null then
    proven := exists (select 1 from public.appointments a where a.customer_id = mine.id and a.status = 'completed' and public.booked_by_account(a.id));
    -- Merging a number-only match into a record that proved nothing would lift its restrictions: it waits.
    if p_by = 'phone' and not p_checked and not proven and not public.link_restricted(mine.id) then return p_customer; end if;
  end if;

  if p_by = 'phone' then
    -- Only what is ahead or still active follows a number; the older history stays with the business.
    update public.appointments set hidden_from_customer = true
    where customer_id = rec.id and (status in ('cancelled', 'completed', 'no_show') or ends_at < clock_timestamp());
    update public.customer_packages p set hidden_from_customer = true
    where p.customer_id = rec.id and (p.status in ('completed', 'ended', 'expired') or (p.status = 'active'
      and (select coalesce(sum(i.quantity), 0) from public.customer_package_items i where i.customer_package_id = p.id)
        <= (select count(*) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
            where i.customer_package_id = p.id and a.status in ('scheduled', 'confirmed', 'completed'))));
  end if;

  insert into public.customer_links (shop_id, customer_id, user_id, matched_by, checked, typed_name, typed_phone, typed_email, confirmed_at)
  values (shop, coalesce(mine.id, rec.id), p_user, p_by, p_checked, rec.full_name, rec.phone, rec.email, case when proven then clock_timestamp() end);

  if mine.id is null then
    update public.customers set user_id = p_user, updated_at = clock_timestamp() where id = rec.id;

    return rec.id;
  end if;
  perform public.merge_customers(mine.id, rec.id);

  return mine.id;
end;
$function$;
revoke all on function public.link_record(uuid, uuid, text, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.link_for_staff(p_customer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec public.customers%rowtype; account uuid; how text;
begin
  select * into rec from public.customers where id = p_customer;
  if not found or rec.user_id is not null or not (public.is_shop_owner(rec.shop_id) or public.is_shop_professional(rec.shop_id)) then
    return p_customer;
  end if;
  begin
    select u.id, 'email' into account, how from auth.users u join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = lower(rec.email) and u.email_confirmed_at is not null;
    if account is null and (select email_claim_enabled from public.app_settings) then
      select u.id, 'phone' into account, how from public.profiles p join auth.users u on u.id = p.user_id
      where p.role = 'customer' and p.phone = public.normalize_br_phone(rec.phone) and u.email_confirmed_at is not null;
    end if;
    if account is not null then
      p_customer := public.link_record(p_customer, account, how, public.was_shown(p_customer, account));
      if exists (select 1 from public.customers c where c.id = p_customer and c.user_id = account) then
        -- The notices of this very action say the business booked for the person, once.
        perform set_config('zenc.linked', p_customer::text, true);
      end if;
    end if;
  exception when others then
    raise warning 'customer link skipped: %', sqlerrm;
  end;

  return p_customer;
end;
$function$;

alter table public.customer_links drop constraint customer_links_ended_reason_check;
alter table public.customer_links add constraint customer_links_ended_reason_check
  check (ended_reason in ('refused', 'contact_corrected', 'account_deleted', 'name_mismatch'));

-- Joins by number that nobody checked, never confirmed, between names that share nothing: undone, without blocking. What the account booked
-- itself moves to a record of its own, as when a business corrects a number.
create function public.undo_mismatched_joins() returns integer
language plpgsql security definer set search_path to '' as $$
declare rec record; own uuid; undone integer := 0;
begin
  for rec in
    select c.id, c.shop_id, c.user_id from public.customers c
    where c.user_id is not null and public.link_restricted(c.id) and c.confirmed_at is null and exists (
      select 1 from public.customer_links l join public.profiles p on p.user_id = l.user_id
      where l.customer_id = c.id and l.ended_at is null and l.matched_by = 'phone' and not l.checked
        and not public.names_share(l.typed_name, concat_ws(' ', p.full_name, p.nickname)))
    for update of c
  loop
    update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'name_mismatch' where customer_id = rec.id and ended_at is null;
    update public.customers set user_id = null where id = rec.id;
    update public.appointments set hidden_from_customer = false where customer_id = rec.id;
    update public.customer_packages set hidden_from_customer = false where customer_id = rec.id;
    if public.has_own_activity(rec.id, rec.user_id) then
      insert into public.customers (shop_id, user_id, full_name) values (rec.shop_id, rec.user_id, public.partial_name(rec.user_id)) returning id into own;
      perform public.move_own_items(rec.id, own, rec.user_id);
    end if;
    perform public.drop_notices(rec.user_id, array(select a.id from public.appointments a where a.customer_id = rec.id), array(select p.id from public.customer_packages p where p.customer_id = rec.id));
    undone := undone + 1;
  end loop;

  return undone;
end;
$$;
revoke all on function public.name_words(text), public.names_share(text, text), public.contact_hash(text), public.was_shown(uuid, uuid), public.undo_mismatched_joins() from public, anon, authenticated;
select public.undo_mismatched_joins();
