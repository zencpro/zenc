begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

-- three items: weights 5000, 12000, 1000 (total 18000); total 10001 -> 2778 + 6667 + 556
select results_eq(
  $$ select item_total_cents, unit_share_cents from public.package_item_totals(10001, '[
    {"service_id":"f7000000-0000-0000-0000-000000000003","name":"C","price_cents":1000,"quantity":1},
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":5000,"quantity":1},
    {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":3000,"quantity":4}
  ]') $$,
  $$ values (2778, 2778), (6667, 1666), (556, 556) $$,
  'proportional to normal price x quantity, in name order, the last item takes the rounding cents'
);
select is(
  (select sum(item_total_cents)::int from public.package_item_totals(10001, '[
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":5000,"quantity":1},
    {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":3000,"quantity":4},
    {"service_id":"f7000000-0000-0000-0000-000000000003","name":"C","price_cents":1000,"quantity":1}
  ]')),
  10001,
  'the shares sum exactly to the total'
);
select results_eq(
  $$ select service_id::text, quantity from public.package_item_totals(10001, '[
    {"service_id":"f7000000-0000-0000-0000-000000000003","name":"C","price_cents":1000,"quantity":2},
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":5000,"quantity":1}
  ]') $$,
  $$ values ('f7000000-0000-0000-0000-000000000001', 1), ('f7000000-0000-0000-0000-000000000003', 2) $$,
  'rows come back ordered by service name'
);

-- zero total
select results_eq(
  $$ select item_total_cents, unit_share_cents from public.package_item_totals(0, '[
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":5000,"quantity":2},
    {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":3000,"quantity":1}
  ]') $$,
  $$ values (0, 0), (0, 0) $$,
  'a free package has zero shares'
);

-- one item, a quantity that does not divide the share
select results_eq(
  $$ select item_total_cents, unit_share_cents from public.package_item_totals(1000, '[
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":3333,"quantity":3}
  ]') $$,
  $$ values (1000, 333) $$,
  'a single item takes the whole total; the unit share is the floor'
);

-- all prices zero: equal split by quantity (A x1, B x2: 33 + 67)
select results_eq(
  $$ select item_total_cents, unit_share_cents from public.package_item_totals(100, '[
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":0,"quantity":1},
    {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":0,"quantity":2}
  ]') $$,
  $$ values (33, 33), (67, 33) $$,
  'with every price at zero the split follows the quantities'
);

-- maximum quantity
select results_eq(
  $$ select item_total_cents, unit_share_cents from public.package_item_totals(12345, '[
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":100,"quantity":50}
  ]') $$,
  $$ values (12345, 246) $$,
  'quantity 50'
);

-- same name: the service id breaks the tie
select results_eq(
  $$ select service_id::text, item_total_cents from public.package_item_totals(101, '[
    {"service_id":"f7000000-0000-0000-0000-000000000002","name":"X","price_cents":1000,"quantity":1},
    {"service_id":"f7000000-0000-0000-0000-000000000001","name":"X","price_cents":1000,"quantity":1}
  ]') $$,
  $$ values ('f7000000-0000-0000-0000-000000000001', 50), ('f7000000-0000-0000-0000-000000000002', 51) $$,
  'equal names are ordered by id'
);

-- the sum is exact for many totals and shapes
select is(
  (select bool_and(shares.sum_cents = totals.total)
   from generate_series(0, 400) as totals(total),
   lateral (select coalesce(sum(item_total_cents), 0)::int as sum_cents from public.package_item_totals(totals.total, '[
     {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":1999,"quantity":3},
     {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":333,"quantity":7},
     {"service_id":"f7000000-0000-0000-0000-000000000003","name":"C","price_cents":1,"quantity":50}
   ]')) shares),
  true,
  'the shares sum to the total for every total from 0 to 400'
);
select is(
  (select bool_and(unit_share_cents * quantity <= item_total_cents and item_total_cents < unit_share_cents * quantity + quantity)
   from public.package_item_totals(9999, '[
     {"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":1999,"quantity":3},
     {"service_id":"f7000000-0000-0000-0000-000000000002","name":"B","price_cents":333,"quantity":7}
   ]')),
  true,
  'the unit share is the floor of the item share per unit'
);

-- invalid input
select throws_ok($$ select * from public.package_item_totals(-1, '[{"service_id":"f7000000-0000-0000-0000-000000000001","name":"A","price_cents":1,"quantity":1}]') $$, 'P0047', 'PACKAGE_INVALID', 'a negative total is invalid');
select throws_ok($$ select * from public.package_item_totals(100, '[]') $$, 'P0047', 'PACKAGE_INVALID', 'no items is invalid');

select * from finish();
rollback;
