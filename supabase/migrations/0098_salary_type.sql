-- Its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.professional_compensation_type add value if not exists 'salary';
