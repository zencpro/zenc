begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('a1070000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.id(kind integer, n integer) returns uuid language sql as $$ select ('a107' || kind || '000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;
create function pg_temp.signup(n integer, name text, phone text) returns void language sql as $$
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at, created_at, updated_at, raw_user_meta_data,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values ('00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't107-' || n || '@example.com', 'x', now(), now(), now(), now(),
    jsonb_strip_nulls(jsonb_build_object('phone', phone, 'full_name', name)), '', '', '', '', '', '', '', '')
$$;
create function pg_temp.err(sql text) returns text language plpgsql as $$
declare
  v_code text;
  v_detail text;
begin
  execute sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_code = returned_sqlstate, v_detail = pg_exception_detail;
  return concat_ws('|', v_code, nullif(v_detail, ''));
end;
$$;
create function pg_temp.lookups(shop uuid default pg_temp.id(1, 1)) returns integer language sql security definer as $$
  select count(*)::int from public.zenc_lookups where shop_id = shop
$$;

update public.app_settings set email_claim_enabled = true;
select pg_temp.signup(1, 'Owner', null), pg_temp.signup(2, 'Pro', null), pg_temp.signup(3, 'Other Owner', null);
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(3));
update public.profiles set role = 'professional' where user_id = pg_temp.u(2);
insert into public.shops (id, name, slug, owner_user_id, timezone, setup_completed_at) values
  (pg_temp.id(1, 1), 'Shop 1', 't107-1', pg_temp.u(1), 'America/Sao_Paulo', now()),
  (pg_temp.id(1, 2), 'Shop 2', 't107-2', pg_temp.u(3), 'America/Sao_Paulo', now());
insert into public.professionals (id, shop_id, name, user_id) values (pg_temp.id(2, 1), pg_temp.id(1, 1), 'Pro', pg_temp.u(2));

-- Accounts
select pg_temp.signup(10, 'Marina Alves', '81911107010');
select pg_temp.signup(11, 'Samuel Neres', '81911107011');
select pg_temp.signup(12, 'Pedro Prado', '81911107012');

-- Base records in Shop 1 (inserted as service/postgres: skips Zenc check)
insert into public.customers (id, shop_id, full_name, phone, active, archived_at) values
  (pg_temp.id(3, 1), pg_temp.id(1, 1), 'Ana Souza', '81911107001', true, null),
  (pg_temp.id(3, 2), pg_temp.id(1, 1), 'Casa Lima', '8133337777', true, null),
  (pg_temp.id(3, 3), pg_temp.id(1, 1), 'Inativo', '81911107003', false, now()),
  (pg_temp.id(3, 4), pg_temp.id(1, 1), 'Anon', '81911107004', true, null),
  (pg_temp.id(3, 5), pg_temp.id(1, 1), 'Sem Numero', null, true, null),
  (pg_temp.id(3, 6), pg_temp.id(1, 1), 'Inativo Repetir', '81911107001', false, now());
update public.customers set anonymized_at = now(), active = false, archived_at = now() where id = pg_temp.id(3, 4);

-- Non-staff/service write skips Zenc check
select is(
  pg_temp.err(format('insert into public.customers (id, shop_id, full_name, phone) values (%L, %L, ''Legacy'', ''81911107010'')', pg_temp.id(3, 7), pg_temp.id(1, 2))),
  'ok',
  'service write with Zenc account phone skips check'
);
select is(pg_temp.lookups(pg_temp.id(1, 2)), 0, 'service write does not count a lookup');

-- Non-staff write with a phone held by another active record succeeds with phone cleared and logged as phone_conflict
select is(
  pg_temp.err(format('insert into public.customers (id, shop_id, full_name, phone) values (%L, %L, ''Self Dup'', ''81911107001'')', pg_temp.id(3, 9), pg_temp.id(1, 1))),
  'ok',
  'non-staff insert with existing shop phone does not fail'
);
select is((select phone from public.customers where id = pg_temp.id(3, 9)), null, 'non-staff conflicting phone is not written');
select is((select count(*)::int from public.customer_phone_history where customer_id = pg_temp.id(3, 9) and reason = 'phone_conflict' and old_value = '81911107001'), 1, 'dropped conflicting phone is recorded in history');

-- Foreign/invalid numbers do not collide and need no lookup
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''F1'', ''+1 415 555 0100'')', pg_temp.id(1, 1))), 'ok', 'first foreign number allowed');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''F2'', ''+1 415 555 0100'')', pg_temp.id(1, 1))), 'ok', 'duplicate foreign number allowed');

-- Format variations & landline collide with P0071 and record name (no lookup required)
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''Dup'', ''+55 (81) 91110-7001'')', pg_temp.id(1, 1))), 'P0071|Ana Souza', 'formatted mobile collides with P0071 and name');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''DupOld'', ''0 21 81 91110-7001'')', pg_temp.id(1, 1))), 'P0071|Ana Souza', 'carrier/old format collides');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''DupLand'', ''(81) 3333-7777'')', pg_temp.id(1, 1))), 'P0071|Casa Lima', 'landline collides with P0071 and name');

-- Edit and reactivation refused with P0071 (no lookup required)
select is(pg_temp.err(format('update public.customers set phone = ''81911107001'' where id = %L', pg_temp.id(3, 5))), 'P0071|Ana Souza', 'edit to existing phone refused with P0071');
select is(pg_temp.err(format('update public.customers set active = true, archived_at = null where id = %L', pg_temp.id(3, 6))), 'P0071|Ana Souza', 'reactivation colliding with active record refused with P0071');

-- Save without prior lookup returns P0070 with no detail, both with and without an account, and writes no lookup row
reset role;
delete from public.zenc_lookups;
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''NoLookAcc'', ''81911107010'')', pg_temp.id(1, 1))), 'P0070', 'insert with account phone without prior lookup returns P0070');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''NoLookNone'', ''81911107003'')', pg_temp.id(1, 1))), 'P0070', 'insert with non-account phone without prior lookup returns P0070');
select is(pg_temp.lookups(), 0, 'trigger writes no zenc_lookups row on P0070');

-- Inactive and anonymised do not block once looked up
select public.lookup_contact(pg_temp.id(1, 1), '81911107003');
select public.lookup_contact(pg_temp.id(1, 1), '81911107004');
select is(pg_temp.lookups(), 2, 'lookup_contact counts the two non-account numbers');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''Novo 3'', ''81911107003'')', pg_temp.id(1, 1))), 'ok', 'inactive record does not hold phone after lookup');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''Novo 4'', ''81911107004'')', pg_temp.id(1, 1))), 'ok', 'anonymised record does not hold phone after lookup');
select is(pg_temp.lookups(), 2, 'allowing save after lookup adds no extra lookup row');

-- Owner direct insert with Zenc account phone after lookup_contact -> P0072 with partial name and no extra lookup row
select public.lookup_contact(pg_temp.id(1, 1), '81911107010');
select is(pg_temp.lookups(), 3, 'lookup_contact counts account number');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''Outra'', ''81911107010'')', pg_temp.id(1, 1))), 'P0072|Marina A.', 'insert after lookup_contact returns P0072 and partial name');
select is(pg_temp.lookups(), 3, 'no extra lookup row after P0072');

-- Forged user_id on direct insert cannot skip lookup requirement or Zenc check
select is(pg_temp.err(format('insert into public.customers (shop_id, user_id, full_name, phone) values (%L, %L, ''Probe'', ''81911107012'')', pg_temp.id(1, 1), pg_temp.u(12))), 'P0070', 'forged user_id without lookup returns P0070');
select is(pg_temp.lookups(), 3, 'forged user_id without lookup writes no lookup row');
select public.lookup_contact(pg_temp.id(1, 1), '81911107012');
select is(pg_temp.err(format('insert into public.customers (shop_id, user_id, full_name, phone) values (%L, %L, ''Probe'', ''81911107012'')', pg_temp.id(1, 1), pg_temp.u(12))), 'P0072|Pedro P.', 'forged user_id after lookup returns P0072');
select is(pg_temp.lookups(), 4, 'no extra lookup row on forged user_id P0072');

-- Past limit: lookup_contact returns limited without writing a row, so saving gives neutral P0070 both with and without an account
reset role;
delete from public.zenc_lookups;
insert into public.zenc_lookups (shop_id, actor, term_hash, found)
select pg_temp.id(1, 1), pg_temp.u(1), decode(lpad(to_hex(n), 2, '0'), 'hex'), false from generate_series(1, 30) n;
select pg_temp.as_user(pg_temp.u(1));
select is(public.lookup_contact(pg_temp.id(1, 1), '81911107012') ->> 'status', 'limited', 'lookup_contact returns limited for account phone past limit');
select is(public.lookup_contact(pg_temp.id(1, 1), '81911107099') ->> 'status', 'limited', 'lookup_contact returns limited for non-account phone past limit');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''LimAcc'', ''81911107012'')', pg_temp.id(1, 1))), 'P0070', 'past limit with account gives neutral P0070');
select is(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone) values (%L, ''LimNone'', ''81911107099'')', pg_temp.id(1, 1))), 'P0070', 'past limit without account gives neutral P0070');
select is(pg_temp.lookups(), 30, 'past limit neither lookup_contact nor trigger writes a row');

-- Reactivation skips Zenc check (even past limit and without lookup)
reset role;
select set_config('request.jwt.claim.sub', '', true);
insert into public.customers (id, shop_id, full_name, phone, active, archived_at) values (pg_temp.id(3, 8), pg_temp.id(1, 1), 'Old Acc', '81911107012', false, now());
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.err(format('update public.customers set active = true, archived_at = null where id = %L', pg_temp.id(3, 8))), 'ok', 'reactivation skips Zenc check even past limit');

-- Precheck duplicate_active_phones() counts duplicate groups (disabled trigger simulates pre-0119 state)
reset role;
select set_config('request.jwt.claim.sub', '', true);
alter table public.customers disable trigger customers_c_phone_owner;
drop index public.customers_shop_phone_key;
insert into public.customers (shop_id, full_name, phone, active) values (pg_temp.id(1, 1), 'Dupe A', '81911107055', true), (pg_temp.id(1, 1), 'Dupe B', '(81) 91110-7055', true);
select is((select businesses || ',' || numbers from public.duplicate_active_phones()), '1,1', 'duplicate_active_phones counts business and number');
delete from public.customers where full_name in ('Dupe A', 'Dupe B');
create unique index customers_shop_phone_key on public.customers (shop_id, public.normalize_br_phone(phone))
  where active and anonymized_at is null and public.normalize_br_phone(phone) is not null;

-- Index itself raises 23505 if trigger is bypassed
select is(split_part(pg_temp.err(format('insert into public.customers (shop_id, full_name, phone, active) values (%L, ''Race'', ''(81) 91110-7001'', true)', pg_temp.id(1, 1))), '|', 1), '23505', 'unique index raises 23505 as backstop');
alter table public.customers enable trigger customers_c_phone_owner;

-- Duplicate check helper is revoked from authenticated
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.err('select * from public.duplicate_active_phones()'), '42501', 'clients cannot call duplicate_active_phones');

-- Both *_find_or_create_customer RPCs: P0071 on own duplicate, P0070 without lookup, P0072 after lookup
reset role;
delete from public.zenc_lookups;
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.err(format('select * from public.owner_find_or_create_customer(%L, ''Dup'', null, ''81911107001'')', pg_temp.id(1, 1))), 'P0071|Ana Souza', 'owner RPC refuses duplicate phone');
select is(pg_temp.err(format('select * from public.owner_find_or_create_customer(%L, ''Acc'', null, ''81911107010'')', pg_temp.id(1, 1))), 'P0070', 'owner RPC requires lookup before account phone');
select public.lookup_contact(pg_temp.id(1, 1), '81911107010');
select is(pg_temp.err(format('select * from public.owner_find_or_create_customer(%L, ''Acc'', null, ''81911107010'')', pg_temp.id(1, 1))), 'P0072|Marina A.', 'owner RPC refuses account phone after lookup');
select pg_temp.as_user(pg_temp.u(2));
select is(pg_temp.err('select * from public.professional_find_or_create_customer(''Dup'', null, ''81911107001'')'), 'P0071|Ana Souza', 'professional RPC refuses duplicate phone');
select is(pg_temp.err('select * from public.professional_find_or_create_customer(''Acc'', null, ''81911107010'')'), 'P0070', 'professional RPC requires lookup before account phone');
select public.lookup_contact(null, '81911107010');
select is(pg_temp.err('select * from public.professional_find_or_create_customer(''Acc'', null, ''81911107010'')'), 'P0072|Marina A.', 'professional RPC refuses account phone after lookup');

-- E-mail of account A + phone of account A allowed; e-mail of A + phone of B refused with P0072 (B's partial name) after lookup
select pg_temp.as_user(pg_temp.u(1));
select public.lookup_contact(pg_temp.id(1, 1), '81911107011');
select is(pg_temp.err(format('select * from public.owner_find_or_create_customer(%L, ''Marina'', ''t107-10@example.com'', ''81911107011'')', pg_temp.id(1, 1))), 'P0072|Samuel N.', 'email A + phone B refused with B partial name');
select is(pg_temp.err(format('select * from public.owner_find_or_create_customer(%L, ''Marina'', ''t107-10@example.com'', ''81911107010'')', pg_temp.id(1, 1))), 'ok', 'email A + phone A allowed');

-- pick_zenc_match inserts with zenc.pick and succeeds
reset role;
delete from public.zenc_lookups;
select pg_temp.as_user(pg_temp.u(1));
select public.lookup_contact(pg_temp.id(1, 1), '81911107011');
select is(pg_temp.err(format('select public.pick_zenc_match(%L, ''81911107011'')', pg_temp.id(1, 1))), 'ok', 'pick_zenc_match allowed after lookup');

-- Confirmation conflict keeps own phone and logs phone_conflict
reset role;
select set_config('request.jwt.claim.sub', '', true);
select pg_temp.signup(20, 'Clara Mendes', '81911107020');
insert into public.customers (id, shop_id, full_name, phone) values (pg_temp.id(3, 20), pg_temp.id(1, 1), 'Walkin Holder', '81911107020');
insert into public.customers (id, shop_id, user_id, full_name, phone) values (pg_temp.id(3, 21), pg_temp.id(1, 1), pg_temp.u(20), 'Clara Old', '81911107029');
update public.customers set confirmed_at = now() where id = pg_temp.id(3, 21);
select is((select phone from public.customers where id = pg_temp.id(3, 21)), '81911107029', 'confirming record keeps own phone on conflict');
select is((select count(*)::int from public.customer_phone_history where customer_id = pg_temp.id(3, 21) and reason = 'phone_conflict' and old_value = '81911107020'), 1, 'confirmation conflict logged in history');

-- Profile phone change with a conflicting record in Shop 1 succeeds, keeps old phone, logs phone_conflict, and logs no refused attempt
select pg_temp.signup(21, 'Lucas Rocha', '81911107030');
insert into public.customers (id, shop_id, full_name, phone) values (pg_temp.id(3, 22), pg_temp.id(1, 1), 'Other Holder', '81911107031');
insert into public.customers (id, shop_id, user_id, full_name, phone, confirmed_at) values (pg_temp.id(3, 23), pg_temp.id(1, 1), pg_temp.u(21), 'Lucas Rocha', '81911107030', now());
delete from public.phone_attempts where user_id = pg_temp.u(21);
select pg_temp.as_user(pg_temp.u(21));
select is(pg_temp.err('select public.update_my_profile(''Lucas Rocha'', ''81911107031'')'), 'ok', 'profile phone change succeeds despite shop conflict');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select is((select phone from public.profiles where user_id = pg_temp.u(21)), '81911107031', 'profile stores new phone');
select is((select phone from public.customers where id = pg_temp.id(3, 23)), '81911107030', 'confirmed record keeps old phone on sync conflict');
select is((select count(*)::int from public.customer_phone_history where customer_id = pg_temp.id(3, 23) and reason = 'phone_conflict' and old_value = '81911107031'), 1, 'sync conflict logged in history');
select is((select count(*)::int from public.phone_attempts where user_id = pg_temp.u(21) and kind = 'refused'), 0, 'no refused phone attempt written');

-- merge_customers gives a confirmed kept record the account's phone once stale is deleted
select pg_temp.signup(22, 'Bia Costa', '81911107040');
insert into public.customers (id, shop_id, full_name, phone) values (pg_temp.id(3, 24), pg_temp.id(1, 1), 'Bia Stale', '81911107040');
insert into public.customers (id, shop_id, user_id, full_name, phone, confirmed_at) values (pg_temp.id(3, 25), pg_temp.id(1, 1), pg_temp.u(22), 'Bia Costa', '81911107049', now());
select public.merge_customers(pg_temp.id(3, 25), pg_temp.id(3, 24));
select is((select phone from public.customers where id = pg_temp.id(3, 25)), '81911107040', 'merge gives confirmed kept record the account phone');

select * from finish();
rollback;
