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

-- Every Zenc answer a business gets: who asked, a keyed hash of what, and whether there was an account.
create table public.zenc_lookups (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops(id) on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  term_hash bytea not null,
  found boolean not null,
  at timestamptz not null default clock_timestamp()
);
create index zenc_lookups_shop_idx on public.zenc_lookups (shop_id, at);
alter table public.zenc_lookups enable row level security;
revoke all on table public.zenc_lookups from public, anon, authenticated;

-- 30 an hour and 100 a day for a business, all its staff together. The same question by the same person within an hour is not a new one.
create function public.count_lookup(p_shop uuid, p_contact text, p_found boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare asked bytea := public.contact_hash(p_contact);
begin
  perform pg_advisory_xact_lock(hashtextextended('zenc:' || p_shop, 0));
  -- Old rows of every business go: a shown name only counts for an hour.
  delete from public.zenc_lookups where at < clock_timestamp() - interval '30 days';
  delete from public.zenc_shown where shown_at < clock_timestamp() - interval '1 day';
  if exists (select 1 from public.zenc_lookups l where l.shop_id = p_shop and l.actor = auth.uid() and l.term_hash = asked and l.found = p_found and l.at > clock_timestamp() - interval '1 hour') then
    return true;
  end if;
  if (select count(*) from public.zenc_lookups l where l.shop_id = p_shop and l.at > clock_timestamp() - interval '1 hour') >= 30
    or (select count(*) from public.zenc_lookups l where l.shop_id = p_shop and l.at > clock_timestamp() - interval '1 day') >= 100 then
    return false;
  end if;
  insert into public.zenc_lookups (shop_id, actor, term_hash, found) values (p_shop, auth.uid(), asked, p_found);

  return true;
end;
$$;

-- The business the caller works in (`p_shop` for an owner; a professional has one) and, for a professional, who they are there.
create function public.staff_scope(p_shop uuid, out shop uuid, out professional uuid)
language plpgsql stable security definer set search_path to '' as $$
begin
  if p_shop is not null and public.is_shop_owner(p_shop) then
    shop := p_shop;

    return;
  end if;
  select p.shop_id, p.id into shop, professional from public.professionals p
  where p.user_id = auth.uid() and p.active and (p_shop is null or p.shop_id = p_shop);
  if shop is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
end;
$$;

-- The customer step's own list: the recent ones, or those matching part of a name, number or e-mail, with today's visibility.
create function public.search_shop_customers(p_shop uuid default null, p_term text default null)
returns table (id uuid, full_name text, email text, phone text, has_account boolean)
language plpgsql stable security definer set search_path to '' as $$
declare
  me record;
  needle text := lower(extensions.unaccent(btrim(coalesce(p_term, ''))));
  digits text := case when coalesce(p_term, '') ~ '[[:alpha:]@]' then '' else regexp_replace(coalesce(p_term, ''), '\D', '', 'g') end;
  whole text := public.normalize_br_phone(digits);
begin
  select * into me from public.staff_scope(p_shop);

  return query
  select c.id, c.full_name, c.email, c.phone, c.user_id is not null
  from public.customers c
  left join lateral (select max(a.starts_at) as last_at from public.appointments a
    where a.customer_id = c.id and (me.professional is null or a.professional_id = me.professional)) seen on true
  where c.shop_id = me.shop and c.active and c.anonymized_at is null
    and (me.professional is null or seen.last_at is not null or c.created_by_professional_id = me.professional)
    and (needle = ''
      or position(needle in lower(extensions.unaccent(c.full_name))) > 0
      or position(needle in lower(coalesce(c.email, ''))) > 0
      or (length(digits) >= 3 and (position(digits in coalesce(c.phone, '')) > 0 or (whole is not null and public.normalize_br_phone(c.phone) = whole))))
  order by coalesce(seen.last_at, c.created_at) desc, c.full_name
  limit 20;
end;
$$;

-- A whole phone or e-mail: the account under it, confirmed e-mail only (nothing else could join it).
create function public.account_by_contact(p_phone text, p_email text) returns uuid
language sql stable security definer set search_path to '' as $$
  select p.user_id from public.profiles p join auth.users u on u.id = p.user_id and u.email_confirmed_at is not null
  where p.role = 'customer' and (lower(u.email) = p_email or (p_email is null and p.phone = p_phone))
  limit 1;
$$;

create function public.show_name(p_customer uuid, p_account uuid) returns void
language sql security definer set search_path to '' as $$
  insert into public.zenc_shown (shop_id, actor, customer_id, account_id, contact_hash)
  select c.shop_id, auth.uid(), c.id, p_account, public.contact_hash(c.phone) from public.customers c where c.id = p_customer;
$$;

-- The whole phone or e-mail typed by staff: the business's own customer with it, else whether an account has it (partial name only).
create function public.lookup_contact(p_shop uuid, p_term text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  me record;
  mail text := case when lower(btrim(coalesce(p_term, ''))) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then lower(btrim(p_term)) end;
  number text := case when coalesce(p_term, '') !~ '[[:alpha:]@]' then public.normalize_br_phone(p_term) end;
  rec public.customers%rowtype;
  account uuid;
  mine public.customers%rowtype;
begin
  select * into me from public.staff_scope(p_shop);
  if mail is null and number is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  select * into rec from public.customers c
  where c.shop_id = me.shop and c.active and c.anonymized_at is null
    and (lower(c.email) = mail or public.normalize_br_phone(c.phone) = number)
  order by (c.user_id is not null) desc, c.updated_at desc limit 1;
  if rec.user_id is not null then
    return jsonb_build_object('status', 'record', 'record', jsonb_build_object('id', rec.id, 'name', rec.full_name, 'has_account', true),
      'account_name', case when public.record_private(rec.id) then public.partial_name(rec.user_id) end);
  end if;

  account := public.account_by_contact(number, mail);
  if not public.count_lookup(me.shop, coalesce(mail, number), account is not null) then
    return jsonb_build_object('status', 'limited') || case when rec.id is null then '{}'::jsonb
      else jsonb_build_object('record', jsonb_build_object('id', rec.id, 'name', rec.full_name, 'has_account', false)) end;
  end if;
  if account is not null then
    -- Served by a colleague, under another number: the business's own record.
    select * into mine from public.customers c where c.shop_id = me.shop and c.user_id = account and c.active;
    if mine.id is not null then
      return jsonb_build_object('status', 'record', 'record', jsonb_build_object('id', mine.id, 'name', mine.full_name, 'has_account', true),
        'account_name', case when public.record_private(mine.id) then public.partial_name(account) end);
    end if;
  end if;
  if rec.id is not null then
    if account is not null then perform public.show_name(rec.id, account); end if;

    return jsonb_build_object('status', 'record', 'record', jsonb_build_object('id', rec.id, 'name', rec.full_name, 'has_account', false),
      'account_name', case when account is not null then public.partial_name(account) end);
  end if;
  if account is null then
    return jsonb_build_object('status', 'none');
  end if;

  return jsonb_build_object('status', 'account', 'account_name', public.partial_name(account));
end;
$$;

-- "Samuel N. · já tem conta", picked: the business's record under the partial name and what staff typed. Only after that name was shown.
create function public.pick_zenc_match(p_shop uuid, p_term text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  me record;
  mail text := case when position('@' in coalesce(p_term, '')) > 0 then lower(btrim(p_term)) end;
  number text := case when coalesce(p_term, '') !~ '[[:alpha:]@]' then public.normalize_br_phone(p_term) end;
  account uuid;
  rec public.customers%rowtype;
begin
  select * into me from public.staff_scope(p_shop);
  if not exists (select 1 from public.zenc_lookups l where l.shop_id = me.shop and l.actor = auth.uid() and l.found
      and l.term_hash = public.contact_hash(coalesce(mail, number)) and l.at > clock_timestamp() - interval '1 hour') then
    raise exception using errcode = 'P0070', message = 'LOOKUP_REQUIRED';
  end if;
  account := public.account_by_contact(number, mail);
  if account is null then
    raise exception using errcode = 'P0070', message = 'LOOKUP_REQUIRED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('link:' || me.shop || ':' || account, 0));
  select * into rec from public.customers c
  where c.shop_id = me.shop and c.active and c.anonymized_at is null and (c.user_id = account or lower(c.email) = mail or public.normalize_br_phone(c.phone) = number)
  order by (c.user_id = account) desc nulls last, c.updated_at desc limit 1;
  if rec.id is null then
    insert into public.customers (shop_id, full_name, email, phone, created_by_professional_id)
    values (me.shop, public.partial_name(account), mail, number, me.professional) returning * into rec;
  end if;
  if rec.user_id is null then
    perform public.show_name(rec.id, account);
  end if;

  return jsonb_build_object('id', rec.id, 'name', rec.full_name);
end;
$$;

-- A record staff picked from the list: whose account its number or e-mail is, before booking it. Counts like any lookup.
create function public.preview_record(p_customer uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  me record;
  rec public.customers%rowtype;
  account uuid;
  number text;
begin
  select * into rec from public.customers where id = p_customer;
  select * into me from public.staff_scope(rec.shop_id);
  if rec.id is null or not rec.active then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;
  if rec.user_id is not null then
    return jsonb_build_object('account_name', case when public.record_private(rec.id) then public.partial_name(rec.user_id) end);
  end if;
  number := public.normalize_br_phone(rec.phone);
  if number is null and rec.email is null then
    return '{}'::jsonb;
  end if;
  account := public.account_by_contact(null, lower(rec.email));
  if account is null and number is not null then
    account := public.account_by_contact(number, null);
  end if;
  if not public.count_lookup(me.shop, coalesce(number, lower(rec.email)), account is not null) then
    return jsonb_build_object('limited', true);
  end if;
  if account is null then
    return '{}'::jsonb;
  end if;
  perform public.show_name(rec.id, account);

  return jsonb_build_object('account_name', public.partial_name(account));
end;
$$;

CREATE OR REPLACE FUNCTION public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
 RETURNS TABLE(id uuid, full_name text, has_account boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  clean_phone text := coalesce(public.normalize_br_phone(target_phone), nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), ''));
  account_id uuid;
  found_row public.customers;
begin
  if clean_name is null then
    raise exception using errcode = 'P0024', message = 'CUSTOMER_NAME_REQUIRED';
  end if;
  if clean_email is not null and clean_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception using errcode = 'P0025', message = 'CUSTOMER_EMAIL_INVALID';
  end if;

  if clean_email is not null then
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if found then
      if not found_row.active then
        raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
      end if;
      return query select found_row.id, found_row.full_name, found_row.user_id is not null;
      return;
    end if;

    select u.id into account_id
    from auth.users u
    join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = clean_email and u.email_confirmed_at is not null;

    -- "Has an account" is an answer about Zenc: it counts in the lookup limit, and past it nothing is said or joined.
    if not public.count_lookup(target_shop, clean_email, account_id is not null) then
      account_id := null;
    end if;

    if account_id is not null then
      select * into found_row from public.customers c where c.shop_id = target_shop and c.user_id = account_id;
      if found then
        if not found_row.active then
          raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
        end if;
        return query select found_row.id, found_row.full_name, found_row.user_id is not null;
        return;
      end if;
    end if;
  end if;

  begin
    insert into public.customers (shop_id, user_id, full_name, email, phone, created_by_professional_id)
    values (target_shop, null, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
  exception when unique_violation then
    -- A concurrent request created the same email first.
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  -- An account's e-mail joins at once, through the same function as every join.
  if account_id is not null and found_row.user_id is null then
    begin
      perform public.link_record(found_row.id, account_id, 'email');
      select * into found_row from public.customers c where c.id = found_row.id;
    exception when others then
      raise warning 'customer link skipped: %', sqlerrm;
    end;
  end if;

  return query select found_row.id, found_row.full_name, found_row.user_id is not null;
end;
$function$;

revoke all on function public.count_lookup(uuid, text, boolean), public.staff_scope(uuid), public.account_by_contact(text, text), public.show_name(uuid, uuid) from public, anon, authenticated;
revoke all on function public.search_shop_customers(uuid, text), public.lookup_contact(uuid, text), public.pick_zenc_match(uuid, text), public.preview_record(uuid) from public, anon;
grant execute on function public.search_shop_customers(uuid, text), public.lookup_contact(uuid, text), public.pick_zenc_match(uuid, text), public.preview_record(uuid) to authenticated;

-- The customer's photo, on confirmed records only: copied and followed like the name and phone.
alter table public.customers add column avatar_path text;

CREATE OR REPLACE FUNCTION public.copy_account_to_confirmed_customer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  account public.profiles%rowtype;
  offered text := public.normalize_br_phone(new.phone);
begin
  if new.user_id is null then
    new.confirmed_at := null;
    new.avatar_path := null;

    return new;
  end if;
  if new.confirmed_at is null then
    new.avatar_path := null;

    return new;
  end if;
  if tg_op = 'UPDATE' and old.confirmed_at is not null then
    return new;
  end if;

  select * into account from public.profiles where user_id = new.user_id;
  if account.phone is null and offered is not null then
    begin
      update public.profiles set phone = offered where user_id = new.user_id;
      account.phone := offered;
    exception when unique_violation then
      null;  -- another account holds the number
    end;
  end if;

  if tg_op = 'UPDATE' then
    insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
    select new.id, new.user_id, v.field, v.old_value, 'confirmed'
    from (values ('full_name', old.full_name, nullif(btrim(account.full_name), '')), ('phone', old.phone, account.phone)) as v(field, old_value, new_value)
    where v.old_value is not null and v.new_value is not null and v.old_value is distinct from v.new_value;
  end if;
  new.full_name := coalesce(nullif(btrim(account.full_name), ''), new.full_name);
  new.phone := coalesce(account.phone, new.phone);
  new.avatar_path := account.avatar_path;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_customer_account_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.confirmed_at := null;
    new.avatar_path := null;

    return new;
  end if;

  new.confirmed_at := old.confirmed_at;
  new.avatar_path := old.avatar_path;
  if old.user_id is null or old.confirmed_at is null then
    return new;
  end if;
  -- The form sends every field on each save: the same value written another way is not a change, and the stored one stays.
  if lower(btrim(new.full_name)) <> lower(btrim(old.full_name))
    or lower(coalesce(btrim(new.email), '')) <> lower(coalesce(old.email, ''))
    or not public.same_phone(new.phone, old.phone) then
    raise exception using errcode = 'P0067', message = 'ACCOUNT_OWNED';
  end if;
  new.full_name := old.full_name;
  new.email := old.email;
  new.phone := old.phone;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_account_to_customers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  -- A record can hold its own number or name (from before it was confirmed, or typed by its shop): what is replaced is kept.
  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select c.id, c.user_id, v.field, v.old_value, 'sync'
  from public.customers c
  cross join lateral (values ('phone', c.phone, new.phone, new.phone is distinct from old.phone), ('full_name', c.full_name, btrim(new.full_name), new.full_name is distinct from old.full_name and nullif(btrim(new.full_name), '') is not null)) as v(field, old_value, new_value, changed)
  where c.user_id = new.user_id and c.confirmed_at is not null and v.changed and v.old_value is not null and v.old_value is distinct from v.new_value;

  if new.phone is distinct from old.phone then
    update public.customers set phone = new.phone, updated_at = clock_timestamp()
    where user_id = new.user_id and confirmed_at is not null and phone is distinct from new.phone;
  end if;
  if new.full_name is distinct from old.full_name and nullif(btrim(new.full_name), '') is not null then
    update public.customers set full_name = btrim(new.full_name), updated_at = clock_timestamp()
    where user_id = new.user_id and confirmed_at is not null and full_name is distinct from btrim(new.full_name);
  end if;

  if new.avatar_path is distinct from old.avatar_path then
    update public.customers set avatar_path = new.avatar_path
    where user_id = new.user_id and confirmed_at is not null and avatar_path is distinct from new.avatar_path;
  end if;

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_customer(target_customer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  cust public.customers%rowtype;
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  if not public.is_my_client(target_customer_id) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select * into cust from public.customers where id = target_customer_id;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', cust.id, 'full_name', cust.full_name, 'phone', cust.phone, 'email', cust.email, 'has_account', cust.user_id is not null, 'avatar_path', cust.avatar_path
    ),
    'stats', (
      select jsonb_build_object(
        'visits', count(*) filter (where a.status = 'completed'),
        'cancelled', count(*) filter (where a.status = 'cancelled'),
        'no_show', count(*) filter (where a.status = 'no_show'),
        'last_visit_at', max(a.starts_at) filter (where a.status = 'completed'),
        'next_visit_at', min(a.starts_at) filter (where a.status in ('scheduled', 'confirmed') and a.starts_at > now()),
        'favorite_service', (
          select f.service_name_snapshot
          from public.appointments f
          where f.professional_id = me.id and f.customer_id = cust.id and f.status = 'completed'
          group by f.service_name_snapshot
          order by count(*) desc, f.service_name_snapshot
          limit 1
        )
      )
      from public.appointments a
      where a.professional_id = me.id and a.customer_id = cust.id
    ),
    'note', (select n.note from public.professional_customer_notes n where n.professional_id = me.id and n.customer_id = cust.id),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.starts_at desc)
      from (
        select a.id, a.starts_at, a.service_name_snapshot as service_name, a.status
        from public.appointments a
        where a.professional_id = me.id and a.customer_id = cust.id
        order by a.starts_at desc
        limit 20
      ) h
    ), '[]'::jsonb)
  );
end;
$function$;

drop trigger profiles_sync_customers on public.profiles;
create trigger profiles_sync_customers after update of full_name, phone, avatar_path on public.profiles for each row execute function public.sync_account_to_customers();

update public.customers c set avatar_path = p.avatar_path from public.profiles p where p.user_id = c.user_id and c.confirmed_at is not null;

-- The periods the privacy policy states hold even when nobody asks anything: lookups 30 days, shown names 1 day, signup counts 7.
create function public.purge_contact_logs() returns void
language sql security definer set search_path to '' as $$
  delete from public.zenc_lookups where at < clock_timestamp() - interval '30 days';
  delete from public.zenc_shown where shown_at < clock_timestamp() - interval '1 day';
  delete from public.signup_phone_checks where window_start < clock_timestamp() - interval '7 days';
$$;
revoke all on function public.purge_contact_logs() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $sql$select cron.schedule('zenc-purge-contact-logs', '17 3 * * *', 'select public.purge_contact_logs();')$sql$;
  end if;
end;
$$;
