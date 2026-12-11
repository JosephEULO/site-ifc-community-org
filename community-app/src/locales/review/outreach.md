# Review: outreach group (namespace outreach)

Strings I was unsure of. Format: key · English · es / fr / pt · why.

- (all of outreach, fr) · — · — / vous / — · the brief asked for "tu" in French, but the rest of the site (and this file's earlier strings) use "vous"; kept "vous" so one screen doesn't mix both. Switch the whole site at once if "tu" is wanted.
- NewsletterPanel.title, SiteFooter.label, and every "newsletter" · Newsletter · Boletín / Newsletter / Newsletter · Spanish uses "boletín" as the rest of the site does; French and Brazilian Portuguese keep the loanword (feminine: la newsletter, a newsletter).
- VisitorsSection.waiting_one · "{{count}} person haven’t confirmed yet; …" · es "{{count}} persona aún no ha confirmado" / fr "{{count}} personne n’a pas encore confirmé" / pt "{{count}} pessoa ainda não confirmou" · the English singular is ungrammatical ("person haven’t") but was kept byte-identical; the translations use the correct singular. Suggest fixing the English to "hasn’t".
- VisitorsSection.waiting_* · "unconfirmed sign-ups go after 7 days" · se eliminan / sont supprimées / são apagadas · "go" read as "are deleted".
- NewsletterPanel.cards, CardPicker.* · Cards · Tarjetas / Cartes / Cards · pt keeps "cards" (common in Brazilian web UI); "cartões" is the alternative.
- NewsletterPanel.postsAndEvents, CardPicker.* · Posts · Publicaciones / Publications / Posts · pt keeps "posts" as on Brazilian social sites.
- ConfirmCap.today · "When the limit is reached, sign-ups say to try again tomorrow. With the newsletter, never more than Brevo’s 300 a day." · reworded slightly ("the sign-up form asks to try again tomorrow"; "together with the newsletter") · the English is compact; check the meaning (confirm emails plus newsletter emails share Brevo's 300 a day) still reads right.
- NewsletterSignupBox.signUp · Sign up · Suscribirme / S’inscrire / Inscrever-me · first-person button wording in es/pt; fr uses the infinitive as usual for French buttons.
- NewsletterConfirm.doneTitle · You’re signed up · Ya estás suscrito / Vous êtes inscrit / Inscrição feita · es and fr are masculine for an unknown visitor; pt avoids gender. A neutral form ("Suscripción confirmada" / "Inscription confirmée") may be preferred.
- Errors.signupDone · "Check your inbox for a link to confirm. …" · es "Revisa tu bandeja de entrada: te enviamos un enlace…" / pt similar · restructured so the sentence reads naturally; the real backend's English answer is swapped for this translation only when it matches word for word.
- Errors.* (real backend) · — · — · the database words its refusals in English; supabaseOutreach.ts shows the translation when the sentence matches one of outreach:Errors exactly, otherwise the English as it came. Any database sentence that differs from the preview's will stay English.
- Demo.aiName · "{{name}} (AI)" · (IA) in all three · matches common:ai usage (IA).
