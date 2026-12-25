-- The database ran in UTC, so current_date was yesterday between 00:00 and 03:00 in Turkey
-- (a payment dated today was rejected). The product is Turkish only; timestamptz values are unchanged.
alter database postgres set timezone to 'Europe/Istanbul';
