-- gear_exchange (ECO-001): film gear members lend, give away or swap with each other, and the requests for it. No money:
-- no prices, fees or deposits are kept anywhere. Safe before the switch is on and safe to run twice.
create table if not exists gear_exchange_items (
  id text primary key,
  owner_id text not null references profiles (id) on delete cascade,
  title text not null check (length(title) between 3 and 100),
  category text not null check (category in ('camera', 'lens', 'lighting', 'grip', 'audio', 'monitor', 'power', 'storage', 'costume_props', 'other')),
  offer text not null check (offer in ('lend', 'give', 'swap')),
  condition text not null check (condition in ('like_new', 'good', 'worn')),
  area text not null check (length(area) between 2 and 80),
  description text not null default '' check (length(description) <= 1500),
  swap_wanted text not null default '' check (length(swap_wanted) <= 300),
  status text not null default 'available' check (status in ('available', 'lent', 'given', 'archived', 'hidden')),
  lent_until text,
  hidden_reason text,
  -- The status it had before a moderator hid it, put back when it is shown again.
  hidden_from text,
  hidden_by text,
  hidden_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index if not exists gear_exchange_items_status on gear_exchange_items (status, created_at);
create index if not exists gear_exchange_items_owner on gear_exchange_items (owner_id, created_at);
create table if not exists gear_exchange_requests (
  id text primary key,
  item_id text not null references gear_exchange_items (id) on delete cascade,
  requester_id text not null references profiles (id) on delete cascade,
  message text not null check (length(message) between 1 and 600),
  wanted_from text,
  wanted_to text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled', 'returned')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_at text
);
create index if not exists gear_exchange_requests_item on gear_exchange_requests (item_id, status);
create index if not exists gear_exchange_requests_requester on gear_exchange_requests (requester_id, created_at);
-- One open request per member per item.
create unique index if not exists gear_exchange_requests_one_pending on gear_exchange_requests (item_id, requester_id) where status = 'pending';
