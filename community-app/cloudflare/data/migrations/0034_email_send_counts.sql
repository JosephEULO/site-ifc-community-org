-- Email senders gauge: a small daily tally kept by src/email.js (sendTransactionalEmail), one row per New York day,
-- provider and outcome. No addresses, subjects or content: only counts.
--   provider 'brevo' | 'resend' | 'cloudflare', outcome 'sent': an email that provider sent.
--   provider 'none', outcome 'failed' | 'retry' | 'not_configured': an attempt no provider could send (an outbox email
--   that waits is counted again at each try, so 'retry' counts attempts, not emails).
create table if not exists email_send_counts (
  day text not null,
  provider text not null,
  outcome text not null,
  n integer not null default 0,
  primary key (day, provider, outcome)
);
