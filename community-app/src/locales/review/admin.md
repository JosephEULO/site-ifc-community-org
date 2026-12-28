# Admin wording: strings to check (namespace "admin")

One line each: key · English · translation (es / fr / pt) · why I was unsure.

- admin.tiers.talent / filmmaker / studio · Talent, Filmmaker, Studio · Talento, Cineasta, Estudio / Talent, Cinéaste, Studio / Talento, Cineasta, Estúdio · tier names from core/membership; translated here as plan names. If tiers should stay English names everywhere, set them back to English. Collective+ Emerging is kept in English (README).
- admin.tiers.community · Community · Miembro de la comunidad / Membre de la communauté / Membro da comunidade · tier name, same question as above.
- admin.AdminPage.sections.health · Health · Estado del sitio / État du site / Saúde do site · "Health" read as site health; es/fr say "site status".
- admin.AdminPage.sections.live (and LiveSettingsForm.title, modules.live.label) · Live · En vivo / En direct / Ao vivo · Live is a module name; translated, not kept as a name. Other areas may keep "Live".
- admin.AuditPanel.title · Audit Log · Registro de actividad / Journal d’audit / Registro de auditoria · es uses "activity log" (more natural than "registro de auditoría" for a community admin).
- admin.CreateSpaceDialog.description / AddMemberDialog.* · "the Lounge" · kept "the Lounge" as the place name in es/fr (README), "o Lounge" in pt · reads oddly in a Spanish/French sentence; a native speaker may prefer "el Lounge" / "le Lounge".
- admin.PageAdminPanel.gradient · The banner gradient is in Change banner and Edit slides. · Cambiar banner / Editar diapositivas … · names of buttons owned by the media and hero areas; must match their translations.
- admin.EditableAbout.* · About · Acerca de / À propos / Sobre · the tab name "About" belongs to the spaces area; should match theirs.
- admin.RemoveDemo.counts.rsvps_* · RSVPs · confirmaciones de asistencia / réponses à des invitations / confirmações de presença · no short native word for RSVP.
- admin.AddRoleForm.aliasesPlaceholder · weapons master, prop weapons · maestro armero, armas de utilería / maître d’armes, armes factices / mestre de armas, armas cenográficas · film-set role names; checked against usual set vocabulary but not certain.
- admin.AddRoleForm.namePlaceholder · Armorer · Armero / Armurier / Armeiro · on-set weapons handler; fr may be "armurier de plateau".
- admin.modules.casting.label (and casting counts) · Casting calls · Castings / Castings / Testes de elenco · pt "teste de elenco" vs "chamada de elenco".
- admin.modules.screening.label · Screening room · Sala de proyección / Salle de projection / Sala de exibição · fine, listed because it is a product feature name.
- admin.modules.talent.label · Actors & Crew · Actores y equipo / Comédiens et équipe / Elenco e equipe · must match the talent area's own page title.
- admin.modules.distributor_report_card.label · Distributor report card · Evaluación de distribuidores / Bulletin des distributeurs / Avaliação de distribuidoras · "report card" has no direct equivalent.
- admin.modules.fiscal_sponsorship.label · Fiscal Sponsorship · Patrocinio fiscal / Parrainage fiscal / Patrocínio fiscal · US nonprofit concept; the terms are the closest common ones.
- admin.GuideForm.tones.hype.label · Hype · Entusiasta / Enthousiaste / Empolgado · a tone name.
- admin.GuideLog.triggers.quiet · Quiet post · Publicación en un Espacio tranquilo / … · unsure what "quiet" means in the guide engine (a post nobody answered, or a quiet Space); I went with the Space reading. Compare GuideForm.behaviours.quietRepliesOn (a post nobody answered).
- admin.HealthPanel.removedKinds.* · English values are the raw keys (errorReports, supportChats …) · natural words in es/fr/pt · English kept exactly as the screen showed it before (raw keys); English could be made readable later.
- admin.HealthPanel.answers_one / tokens_one · "{{n}} answers" / "{{n}} tokens" · singular in es/fr/pt · English kept plural for 1 to match the old text exactly.
- admin.apiKeys.keys.*.steps · steps on third-party dashboards · button and menu names (Create key, Settings, Keys & IDs …) left in English in every language · those dashboards are in English, so the names match what the admin sees.
- admin.PlanRow.perMonth · {{price}}/mo · {{price}}/mes /mois /mês · price is formatted with fmtMoney (USD) in the reader's language.
- admin.Ambassadors.hosts · Hosts (optional) · Espacio a su cargo / Anime / Cuida de · "hosts a Space" is unusual wording; check the tone.
- admin.TrashPanel.removedOn · Removed for good on {{date}}. · future tense in es/pt ("Se eliminará…", "Será removido…") because the date is in the future.
- admin.StripeConnection.liveMode · Live mode: real payments · Modo real / Mode production / Modo produção · Stripe's own dashboards say "live mode"; translated by meaning.

### KC-008, sign-up card social profile and Other reason (Dec 21, 2026)

admin.Onboarding.social, Onboarding.whyOther, CardEdit.whyOther, CardEdit.social, socialPlatform, socialUrl, socialNone,
socialHint and CardEdit.platforms.other are machine-written drafts in es, fr and pt (platform names are brand names and stay
as written). Onboarding.reasons.get_work_seen and come_to_events now read "Share my work" and "Attend events" (the owner's
mockups); es, fr and pt drafts updated.
