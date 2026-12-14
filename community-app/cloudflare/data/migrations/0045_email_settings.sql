-- Email settings for the branded layout (email_template_v2; owner, Dec 14, 2026). One row: the name and title in the
-- founder's sign-off at the foot of the branded emails ("See you on set," / Joseph Eulo / Founder, Indie Film
-- Collective). A setting, not written into the template: the Super Admin changes it with PUT /admin/email-settings, and
-- each change is in the audit log. Safe to run more than once.
create table if not exists email_settings (
  id integer primary key check (id = 1),
  signoff_name text not null default 'Joseph Eulo' check (length(trim(signoff_name)) between 1 and 80),
  signoff_title text not null default 'Founder, Indie Film Collective' check (length(signoff_title) <= 120),
  updated_at text,
  updated_by text references profiles (id) on delete set null
);
insert or ignore into email_settings (id) values (1);
