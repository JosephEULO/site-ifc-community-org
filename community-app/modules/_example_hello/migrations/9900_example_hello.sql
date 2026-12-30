-- example_hello (test-only sample, KIT-001): its one table. Block 9900–9909 is for tests only: this file is never copied
-- into cloudflare/data/migrations/ and never reaches a real database (cloudflare/data/test/helpers.mjs applies it).
create table if not exists example_hello_greetings (
  id integer primary key autoincrement,
  words text not null check (length(trim(words)) between 1 and 200),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
insert into example_hello_greetings (words) select 'Hello from the module kit' where not exists (select 1 from example_hello_greetings);
