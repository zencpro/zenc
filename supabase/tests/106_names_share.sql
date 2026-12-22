begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

create temporary table name_case (
  typed text,
  account text,
  expected boolean,
  label text
) on commit drop;

insert into name_case (typed, account, expected, label) values
  ('Mario', 'Samuel Neres', false, 'different names'),
  ('Mari do salão', 'Marina Alves', true, 'short form with generic words'),
  ('Marina Alves', 'Mari', true, 'reverse short form'),
  ('Dona Neide', 'Maria Neide', false, 'later given name without nickname'),
  ('JOSÉ', 'jose silva', true, 'accents and case ignored'),
  ('Conceição', 'conceicao lima', true, 'cedilla and tilde ignored'),
  ('Alves Marina', 'Marina Alves', false, 'word order ignored'),
  ('Cliente', 'Cliente Novo', false, 'generic word cliente'),
  ('dona', 'dona maria', false, 'generic word dona alone'),
  ('seu', 'seu joao', false, 'generic word seu alone'),
  ('salão', 'salao da ana', false, 'generic word salao alone'),
  ('da', 'maria da silva', false, 'linking word da alone'),
  ('de', 'ana de souza', false, 'linking word de alone'),
  ('do', 'pedro do carmo', false, 'linking word do alone'),
  ('Lu', 'Luana', false, 'two-letter prefix ignored'),
  ('Lu', 'Lu Silva', true, 'equal two-letter word shares'),
  ('Duda', 'Maria Eduarda', false, 'nickname not prefix: duda'),
  ('Beto', 'Roberto', false, 'nickname not prefix: beto'),
  ('', 'Marina Alves', false, 'empty typed name'),
  ('Marina Alves', '', false, 'empty account name'),
  (null, 'Marina Alves', false, 'null typed name'),
  ('Marina Alves', null, false, 'null account name'),
  (null, null, false, 'both null'),
  ('Mari', 'Mario Souza', true, 'three-letter prefix matches Mario'),
  ('José Silva', 'Marina Silva', false, 'shared surname alone');

select is(public.first_names_match(typed, account, null), expected, label) from name_case;
select is(public.first_names_match('Dona Neide', 'Maria Neide', 'Neide'), true, 'nickname matches later given name');

select is(public.name_words(' Dona  Maria da Silva '), array['maria', 'silva'], 'name_words cleans titles, linkers, spaces');
select is(public.name_words('Dr. João-Pedro S. Lima'), array['joao', 'pedro', 'lima'], 'name_words drops title, initial, accents');

select * from finish();
rollback;
