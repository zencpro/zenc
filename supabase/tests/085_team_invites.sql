begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('9b900000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.as_user(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claim.sub', who::text, true)
$$;

-- 1 partner, 2 customer, 3 other business's owner, 4 professional elsewhere (active), 5 deactivated elsewhere, 6 staff here,
-- 7 a customer who never confirmed the e-mail, 8 another customer, 9 second partner.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, last_sign_in_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(n), 'authenticated', 'authenticated', 't85-' || n || '@example.com', 'x',
  case when n = 7 then null else now() end, case when n = 7 then null else now() end
from generate_series(1, 9) n;
update public.profiles set full_name = 'Person ' || right(user_id::text, 2) where user_id::text like '9b9%';
update public.profiles set role = 'owner' where user_id in (pg_temp.u(1), pg_temp.u(3), pg_temp.u(9));
update public.profiles set role = 'professional' where user_id in (pg_temp.u(4), pg_temp.u(5), pg_temp.u(6));
insert into public.shops (id, name, slug, owner_user_id, timezone) values
  ('9ba00000-0000-0000-0000-000000000001', 'T85 Studio', 't85-a', pg_temp.u(1), 'America/Sao_Paulo'),
  ('9ba00000-0000-0000-0000-000000000002', 'T85 Other', 't85-b', pg_temp.u(3), 'America/Sao_Paulo');
insert into public.shop_members (shop_id, user_id) values ('9ba00000-0000-0000-0000-000000000001', pg_temp.u(9));
insert into public.professionals (id, shop_id, user_id, name, active, archived_at) values
  ('9bb00000-0000-0000-0000-000000000004', '9ba00000-0000-0000-0000-000000000002', pg_temp.u(4), 'Elsewhere', true, null),
  ('9bb00000-0000-0000-0000-000000000005', '9ba00000-0000-0000-0000-000000000002', pg_temp.u(5), 'Gone elsewhere', false, now()),
  ('9bb00000-0000-0000-0000-000000000006', '9ba00000-0000-0000-0000-000000000001', pg_temp.u(6), 'Here', true, null),
  ('9bb00000-0000-0000-0000-000000000010', '9ba00000-0000-0000-0000-000000000001', null, 'Free chair', true, null),
  ('9bb00000-0000-0000-0000-000000000011', '9ba00000-0000-0000-0000-000000000001', null, 'Second chair', true, null);
-- What the customer (2) has booked at the other business: one visit ahead, one active plan, one package with sessions left.
insert into public.customers (id, shop_id, user_id, full_name) values ('9bc00000-0000-0000-0000-000000000002', '9ba00000-0000-0000-0000-000000000002', pg_temp.u(2), 'Customer');
insert into public.services (id, shop_id, name, duration_minutes, price_cents) values ('9bd00000-0000-0000-0000-000000000001', '9ba00000-0000-0000-0000-000000000002', 'Cut', 30, 1000);
delete from public.professional_services where shop_id = '9ba00000-0000-0000-0000-000000000002';
insert into public.professional_services (id, shop_id, professional_id, service_id) values ('9be00000-0000-0000-0000-000000000001', '9ba00000-0000-0000-0000-000000000002', '9bb00000-0000-0000-0000-000000000004', '9bd00000-0000-0000-0000-000000000001');
insert into public.appointments (shop_id, professional_id, customer_id, professional_service_id, service_id, starts_at, ends_at, occupied_until, status,
  service_name_snapshot, service_duration_minutes_snapshot, service_price_cents_snapshot, professional_buffer_minutes_snapshot)
values ('9ba00000-0000-0000-0000-000000000002', '9bb00000-0000-0000-0000-000000000004', '9bc00000-0000-0000-0000-000000000002', '9be00000-0000-0000-0000-000000000001',
  '9bd00000-0000-0000-0000-000000000001', now() + interval '3 days', now() + interval '3 days 30 minutes', now() + interval '3 days 30 minutes', 'scheduled', 'Cut', 30, 1000, 0);

create function pg_temp.invite(email text, level text, professional uuid default null) returns text language sql as $$
  select public.create_team_invite(email, level, professional)
$$;
create function pg_temp.pending(who uuid) returns uuid language sql security definer as $$
  select id from public.team_invites where invitee_user_id = who and status = 'pending'
$$;

------------------------------------------------------------------ who can invite, and whom
select pg_temp.as_user(pg_temp.u(6));
select throws_ok($$ select public.create_team_invite('t85-2@example.com', 'partner') $$, '42501', null, 'staff cannot invite');
select pg_temp.as_user(pg_temp.u(2));
select throws_ok($$ select public.create_team_invite('t85-8@example.com', 'partner') $$, '42501', null, 'nor a customer');

select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.invite('nobody@example.com', 'partner'), 'new_account', 'an unknown e-mail is a new account: the usual invite');
select throws_ok($$ select pg_temp.invite('t85-3@example.com', 'partner') $$, 'P0060', null, 'another business''s owner is refused');
select throws_ok($$ select pg_temp.invite('t85-4@example.com', 'partner') $$, 'P0060', null, 'and someone working elsewhere');
select throws_ok($$ select pg_temp.invite('t85-9@example.com', 'partner') $$, 'P0061', null, 'a partner is already in');
select throws_ok($$ select pg_temp.invite('t85-6@example.com', 'partner') $$, 'P0061', null, 'so is someone who works here (promote instead)');
select throws_ok($$ select pg_temp.invite('t85-2@example.com', 'manager') $$, 'P0062', null, 'only the two levels');
select throws_ok($$ select pg_temp.invite('t85-2@example.com', 'professional') $$, 'P0062', null, 'staff needs the professional they will be');
select throws_ok($$ select pg_temp.invite('t85-2@example.com', 'professional', '9bb00000-0000-0000-0000-000000000006') $$, 'P0062', null, 'which must be free');
select throws_ok($$ select pg_temp.invite('t85-2@example.com', 'professional', '9bb00000-0000-0000-0000-000000000004') $$, 'P0062', null, 'and of this business');

select is(pg_temp.invite(' T85-2@Example.com ', 'partner'), 'invited', 'an existing account gets an invite, whatever the e-mail''s case');
select is(pg_temp.invite('t85-5@example.com', 'professional', '9bb00000-0000-0000-0000-000000000010'), 'invited', 'someone deactivated elsewhere can be invited');
select throws_ok($$ select pg_temp.invite('t85-2@example.com', 'partner') $$, 'P0063', null, 'inviting again right away is sending too much');
reset role;
select results_eq(
  $$ select event_type, recipient_user_id, payload ->> 'level', payload ->> 'shop_name' from public.notification_outbox where event_type = 'team.invite_email' and recipient_user_id::text like '9b9%' order by recipient_user_id $$,
  $$ values ('team.invite_email', pg_temp.u(2), 'partner', 'T85 Studio'), ('team.invite_email', pg_temp.u(5), 'professional', 'T85 Studio') $$,
  'one e-mail each is queued');
select is((select count(*)::int from public.profiles where user_id = pg_temp.u(2) and role = 'customer'), 1, 'and nothing changes until they accept');
select is((select count(*)::int from public.shop_member_events where action = 'invited' and shop_id = '9ba00000-0000-0000-0000-000000000001'), 2, 'both are logged');
select results_eq(
  $$ select event_type, recipient_email from public.claim_notification_batch(100) where event_type = 'team.invite_email' and recipient_email like 't85-%' order by recipient_email $$,
  $$ values ('team.invite_email', 't85-2@example.com'), ('team.invite_email', 't85-5@example.com') $$,
  'the dispatcher gets the address, once each');

------------------------------------------------------------------ the list the partners see
-- An invite to a new e-mail: the account exists, is linked, and never signed in.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(10), 'authenticated', 'authenticated', 't85-10@example.com', 'x');
update public.professionals set user_id = pg_temp.u(10), invited_at = now() where id = '9bb00000-0000-0000-0000-000000000011';
select pg_temp.as_user(pg_temp.u(9));
select results_eq(
  $$ select kind, email, level, expired from public.list_team_invites() order by email $$,
  $$ values ('account', 't85-10@example.com', 'professional', false), ('invite', 't85-2@example.com', 'partner', false), ('invite', 't85-5@example.com', 'professional', false) $$,
  'pending invites of both kinds');
select pg_temp.as_user(pg_temp.u(6));
select throws_ok($$ select * from public.list_team_invites() $$, '42501', null, 'staff do not see it');
select throws_ok($$ select * from public.team_invites $$, '42501', null, 'the table is closed');
select throws_ok($$ select public.is_in_other_business(pg_temp.u(2), '9ba00000-0000-0000-0000-000000000001') $$, '42501', null, 'and the helper');

------------------------------------------------------------------ resend and cancel
select pg_temp.as_user(pg_temp.u(1));
select throws_ok(format('select public.resend_team_invite(%L)', pg_temp.pending(pg_temp.u(2))), 'P0063', null, 'not within ten minutes');
reset role;
update public.team_invites set last_sent_at = now() - interval '11 minutes', expires_at = now() - interval '1 day' where invitee_user_id = pg_temp.u(2);
select pg_temp.as_user(pg_temp.u(1));
select ok((select expired from public.list_team_invites() where email = 't85-2@example.com'), 'an old one shows as expired');
select lives_ok(format('select public.resend_team_invite(%L)', pg_temp.pending(pg_temp.u(2))), 'and can be sent again');
reset role;
select ok((select expires_at > now() + interval '6 days' and sent_count = 2 from public.team_invites where invitee_user_id = pg_temp.u(2)), 'for another week');
select is((select count(*)::int from public.notification_outbox where event_type = 'team.invite_email' and recipient_user_id = pg_temp.u(2)), 2, 'with a new e-mail');

------------------------------------------------------------------ what the invitee sees
select pg_temp.as_user(pg_temp.u(2));
select results_eq(
  $$ select shop_name, shop_slug, level, upcoming_bookings, active_plans, packages_with_sessions from public.get_my_team_invites() $$,
  $$ values ('T85 Studio', 't85-a', 'partner', 1, 0, 0) $$,
  'the business, the level and what they have as a customer');
select pg_temp.as_user(pg_temp.u(8));
select is((select count(*)::int from public.get_my_team_invites()), 0, 'nobody else''s');
select throws_ok(format('select public.accept_team_invite(%L)', pg_temp.pending(pg_temp.u(2))), 'P0062', null, 'nor accepts it');
select throws_ok(format('select public.decline_team_invite(%L)', pg_temp.pending(pg_temp.u(2))), 'P0062', null, 'nor declines it');

------------------------------------------------------------------ accepting
select pg_temp.as_user(pg_temp.u(2));
select lives_ok(format('select public.accept_team_invite(%L)', pg_temp.pending(pg_temp.u(2))), 'the customer accepts');
select ok(public.is_shop_owner('9ba00000-0000-0000-0000-000000000001'), 'and has the owner''s access');
reset role;
select is((select role::text from public.profiles where user_id = pg_temp.u(2)), 'owner', 'with the role the app routes by');
select is((select count(*)::int from public.customers where user_id = pg_temp.u(2)), 1, 'what they had as a customer stays');
select results_eq(
  $$ select user_id from public.notifications where kind = 'team_invite_accepted' and shop_id = '9ba00000-0000-0000-0000-000000000001' order by user_id $$,
  $$ values (pg_temp.u(1)), (pg_temp.u(9)) $$, 'the other partners are told');

select pg_temp.as_user(pg_temp.u(5));
select lives_ok(format('select public.accept_team_invite(%L)', pg_temp.pending(pg_temp.u(5))), 'the staff invite is accepted');
reset role;
select results_eq($$ select id from public.professionals where user_id = pg_temp.u(5) $$, $$ values ('9bb00000-0000-0000-0000-000000000010'::uuid) $$,
  'they are that professional, and the old deactivated link is released');
select is((select role::text from public.profiles where user_id = pg_temp.u(5)), 'professional', 'as staff');

------------------------------------------------------------------ declining, cancelling, expiring, limits
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.invite('t85-8@example.com', 'partner'), 'invited', 'another invite');
select is(pg_temp.invite('t85-7@example.com', 'partner'), 'invited', 'and one for an unconfirmed account');
select pg_temp.as_user(pg_temp.u(7));
select throws_ok(format('select public.accept_team_invite(%L)', pg_temp.pending(pg_temp.u(7))), 'P0062', null, 'which cannot accept before confirming the e-mail');
select pg_temp.as_user(pg_temp.u(8));
select lives_ok(format('select public.decline_team_invite(%L)', pg_temp.pending(pg_temp.u(8))), 'a decline');
reset role;
select is((select count(*)::int from public.notifications where kind = 'team_invite_declined' and shop_id = '9ba00000-0000-0000-0000-000000000001'), 3, 'tells every partner');

select pg_temp.as_user(pg_temp.u(1));
select lives_ok(format('select public.cancel_team_invite(%L)', pg_temp.pending(pg_temp.u(7))), 'cancelled');
reset role;
select is((select count(*)::int from public.notification_outbox where recipient_user_id = pg_temp.u(7) and event_type = 'team.invite_email' and status = 'pending'), 0, 'its unsent e-mail goes with it');

update public.team_invites set last_sent_at = now() - interval '1 hour' where invitee_user_id = pg_temp.u(8);
select pg_temp.as_user(pg_temp.u(1));
select is(pg_temp.invite('t85-8@example.com', 'partner'), 'invited', 'inviting again later is fine');
reset role;
update public.team_invites set expires_at = now() - interval '1 minute' where invitee_user_id = pg_temp.u(8) and status = 'pending';
select pg_temp.as_user(pg_temp.u(8));
select throws_ok(format('select public.accept_team_invite(%L)', pg_temp.pending(pg_temp.u(8))), 'P0062', null, 'an expired invite cannot be accepted');
select is((select count(*)::int from public.get_my_team_invites()), 0, 'and is not offered');
reset role;

-- 20 a day per business.
insert into public.team_invites (shop_id, invitee_user_id, email, level, status)
select '9ba00000-0000-0000-0000-000000000001', pg_temp.u(8), 't85-8@example.com', 'partner', 'cancelled' from generate_series(1, 20);
select pg_temp.as_user(pg_temp.u(1));
select throws_ok($$ select pg_temp.invite('t85-7@example.com', 'partner') $$, 'P0063', null, 'the twenty-first of the day is refused');
reset role;

select * from finish();
rollback;
