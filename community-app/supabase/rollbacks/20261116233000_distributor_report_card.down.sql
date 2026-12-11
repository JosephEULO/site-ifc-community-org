-- Undo 20261116233000_distributor_report_card.sql. This removes the module and everything in it (listings, reviews and
-- the distribution guide), so only run it if you mean to.
drop function if exists public.save_report_card_guide(text);
drop function if exists public.update_report_card_company(uuid, text, text, text, boolean);
drop function if exists public.set_report_card_review_hidden(uuid, boolean, text);
drop function if exists public.delete_report_card_review(uuid);
drop function if exists public.save_report_card_review(uuid, int, int, text, boolean, text, int, boolean);
drop function if exists public.add_report_card_company(text, text, text);
drop function if exists public.report_card_company_reviews(uuid);
drop function if exists public.report_card_companies_list();
drop table if exists public.report_card_reviews;
drop table if exists public.report_card_companies;
drop table if exists public.report_card_guide;
drop function if exists private.report_card_staff();
drop function if exists private.report_card_visible();
drop function if exists private.report_card_on();
delete from public.community_modules where id = 'distributor_report_card';
-- The audit log keeps its entries, so its list of kinds keeps the report card ones.
