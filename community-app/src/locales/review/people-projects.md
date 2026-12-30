# Review notes: people-projects (profiles, studioProfile, studioProjects, studioEvents, moderation, collab, account)

Format: key · English · es / fr / pt · why

- profiles:ProfileSectionDnd.placeIn · "{{n}} of {{total}} in the {{column}}" · "{{n}} de {{total}} en la {{column}}" / "{{n}} sur {{total}} dans la {{column}}" / "{{n}} de {{total}} na {{column}}" · The article is in the sentence, so it only works because "columna/colonne/coluna" are feminine in all three. A new column name of another gender would need its own key.
- profiles:ProfileSectionDnd.isNow · "{{name}} is now {{place}}." · "{{name}} ahora está en la posición {{place}}." / "{{name}} est maintenant en position {{place}}." / "{{name}} agora está na posição {{place}}." · This is read aloud by screen readers. "posición/position/posição" was added so it reads naturally before "1 de 3 …".
- profiles:ProfileSectionDnd.pickedUp / dropped · "Picked up {{name}}…" · "Tomaste {{name}}… moverla" / "Vous avez saisi {{name}}… la déplacer" / "Você pegou {{name}}…" · The pronouns are feminine (sección/section). They are used for Studio cards too. "Tarjeta" and "carte" are feminine too, but pt "cartão" is masculine. The pt wording avoids the pronoun, so it still reads correctly. Words follow cardLayout:CardArranger.
- profiles:ProfileSectionDnd.drag · "Drag {{name}}, {{place}}" · "Arrastrar …" / "Faire glisser …" / "Arrastar …" · Label for the drag handle button. Infinitive used, like other button labels.
- profiles:ProfileSections.reset · "Reset to default" (was "Reset") · "Restablecer el orden predeterminado" / "Rétablir l’ordre par défaut" / "Voltar ao padrão" · The English key had drifted from the screen's English ("Reset to default", and the test checks it), so it was corrected in all four.
- studioProfile:CardOrder.cards.glance · "At a glance" · "De un vistazo" / "En bref" / "Em resumo" · Card name. "En bref" and "Em resumo" are looser than the English.
- studioProfile:CardOrder.cards.work · "Featured work" · "Trabajo destacado" / "Travaux à la une" / "Trabalhos em destaque" · "à la une" is a press term; "en vedette" is a possible alternative.
- studioProjects:Errors.tier · "Creating projects comes with the Collective+ Creator level and up." · "…membresía Filmmaker o superior." / "…à partir de l’adhésion Filmmaker." / "…assinatura Filmmaker ou superior." · Filmmaker is the plan name, kept in English. "Membresía", "adhésion" and "assinatura" should match the Billing area's wording.
- studioProjects:Errors.limitHours_* · "… You can start another in about {{count}} hours." · "en aproximadamente …" / "dans environ …" / "em cerca de …" · Plural on hours only. {{limit}} is always 3 or more today, so "projects" stays plural.
- moderation:ProjectReports.firstReported · "first reported {{ago}}" · "primer reporte {{ago}}" / "premier signalement {{ago}}" / "primeira denúncia {{ago}}" · {{ago}} comes from fmtAgo ("hace 5 min", "il y a 5 min", "há 5 min"). Lower case on purpose: it follows a "·".
- moderation:ProjectReports.reports_* / title · "report(s)", "Reported projects" · "reporte(s)" / "signalement(s)" / "denúncia(s)" · Matches the words the existing Report dialogs use (es "reportar", pt "denunciar"). Check these against moderation:QueueItem.
- moderation:ProjectReports.leaveUp · "Leave it up" · "Dejarlo visible" / "Le laisser en ligne" / "Deixar visível" · The meaning is "show it again". The DB error "Choose Leave it up or Hide." is still in English (see below).
- account:JoinPage.newsletterNote · "You'll get our newsletter. You can turn it off anytime in Settings." · "…en Configuración." / "…dans les Paramètres." / "…em Configurações." · Must match the name of the Settings page in each language.

## Not translated on purpose
- Audit-log summaries written by src/core/projectsDir/mockProjectsDir.ts (for example "Hid X's project …") stay in English. They are saved records, and staff read them in any language.
- Live-site errors: src/core/projectsDir/types.ts projectErrorText() maps the database's known English project messages to studioProjects:Errors.* (including the daily-limit, report-limit and note-length messages that carry numbers). Other database messages (for example "Choose Leave it up or Hide.", "Pick a reason.", "This account was deleted.") still show in English.
- EventRow's date tile keeps left-0 / left-3 (studioEvents.ui.test.tsx checks those classes), with rtl:right-* added so it sits on the start side in right-to-left languages. pl-8 became ps-8.

### KC-008, pronouns drop-down (Dec 21, 2026)

profiles.Pronouns.* (choose, the six choices, Prefer not to say, Let me type my own…, the box's label and example) are
machine-written drafts in es, fr and pt. The value saved is the English choice (she/her, Any pronouns...); only the label shown
is translated. Please check the es/fr/pt pronoun forms (elle, iel, elu) with a fluent speaker.
