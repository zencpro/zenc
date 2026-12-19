begin;

create extension if not exists pgtap with schema extensions;

select no_plan();

-- One table of cases for the server's rule and the app's: tests/unit/phone.test.ts reads the rows below (one per line: typed, stored).
create temporary table phone_case (typed text, stored text) on commit drop;
insert into phone_case values
  ('81999991234', '81999991234'),
  ('(81) 99999-1234', '81999991234'),
  ('+55 81 99999-1234', '81999991234'),
  ('5581999991234', '81999991234'),
  ('081 99999-1234', '81999991234'),
  ('0 21 81 99999-1234', '81999991234'),
  ('8188881234', '81988881234'),
  ('8133334444', '8133334444'),
  ('55999991234', '55999991234'),
  ('81 2111-1111', '8121111111'),
  ('', NULL),
  ('abc', NULL),
  ('12345678', NULL),
  ('81000000', NULL),
  ('99999-1234', NULL),
  ('81 1234-5678', NULL),
  ('01999991234', '19999991234'),
  ('81899991234', NULL),
  ('819999912345', NULL),
  ('+1 415 555 0100', NULL);

select is(public.normalize_br_phone(typed), stored, 'typed ' || coalesce(nullif(typed, ''), '(empty)')) from phone_case;

select * from finish();
rollback;
