# Translations to check with a native speaker

Spanish (Latin American), French (France) and Portuguese (Brazilian) were translated by Claude on Nov 16 2026. These are the strings each area was least sure of, with the reason. Everything else should still get a read-through before launch. Tier names (Filmmaker, Talent, Studio, Collective+ Emerging) are kept in English in every language as plan names.

Automatic translation of members' writing: @mentions, #hashtags, links, code, display names (the author's and the reader's) and runs of capitalised words such as "Maya Okafor" are kept as written. A name typed without @ that isn't a display name and isn't capitalised (or is one capitalised word, such as a first name of someone else) can still be changed by the translation model. The original is always one tap away (See original).

## admin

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

## collab

# Review: collab group (namespaces collab, projects, events, perks, connections)

Strings I was unsure of. Format: namespace.key | English | translation (es / fr / pt) | why.

- collab.Labels.audience.filmmakers, collab.CastingPage.introTier, collab.FilmsPage.tier, collab.CastingCallPage.tier | "Collective+ Creator" / "Talent tier" | es nivel Cineasta / nivel Talento; fr niveau Cinéaste / niveau Talent; pt nível Cineasta / nível Talento | membership tier names: translated as words; check they match whatever the membership screens call the tiers.
- collab.Labels.department.Producing / .Production | "Producing" / "Production" | es Producción / Equipo de producción; fr Production / Régie; pt Produção / Equipe de produção | two departments that are one word in Romance languages; "Production" read as the production office crew.
- collab.Labels.roleKind.featured | "Featured" | es Personaje con frase; fr Silhouette parlante; pt Participação | no exact equivalent of a US "featured" part.
- collab.Labels.roleKind.host | "Host" | es Presentador; fr Animation; pt Apresentação | es is masculine; a neutral form may be preferred.
- collab.Labels.audition.self_tape | "Self-tape" | Self-tape in all three | industry loanword, kept in English.
- collab.Labels.union.* | "Non-union" / "Union" | es Sin sindicato / Sindicato; fr Non syndiqué / Syndiqué; pt Sem sindicato / Sindicalizado | US union idea; SAG-AFTRA kept as a name.
- collab.Labels.application.* | "Shortlisted", "Hired" ... | feminine forms (es Preseleccionada, fr Présélectionnée, pt Pré-selecionada) | agree with "la postulación / la candidature / a candidatura".
- collab.JobForm.titlePlaceholder | "Gaffer for a two-day short" | es Gaffer…; fr Chef électricien…; pt Gaffer… | "gaffer" is used on Spanish and Brazilian sets; French uses chef électricien.
- collab.JobForm.ratePlaceholder, collab.CastingCallForm.payPlaceholder | "$350 a day" | es 350 $ por día; fr 350 $ par jour; pt US$ 350 por dia | example amounts stay in dollars (the community is US-based).
- collab.CastingPage.title and related | "Casting calls" | es Castings; fr Castings; pt Testes de elenco | Brazilian usage varies ("seleção de elenco", "casting").
- collab.Films.screening.title | "The Screening room" | es La Sala de proyección; fr La Salle de projection; pt A Sala de exibição | a place name; translated, unlike Rough Cuts and the Lounge which stay in English.
- collab.Films.rough_cut.empty/missing | "rough cut" (a film) | es montaje; fr montage; pt corte | the section name Rough Cuts stays in English; the thing itself is translated.
- collab.FeedbackSection.notes / yourNote | "Notes" / "Your note" | pt Comentários / Seu comentário (same as "comments") | Portuguese "notas" reads as grades; both kinds became "comentários".
- collab.JobsPage.eyebrow, ProjectsPage.eyebrow | "Make" | es Crear; fr Créer; pt Criar | a menu group name; should match the navigation's own wording.
- collab.MessagesPage.eyebrow | "Connect" | es Conectar; fr Échanger; pt Conectar | menu group name; should match the navigation.
- events.EventsPage.eyebrow | "Gather" | es Reunirse; fr Se retrouver; pt Encontrar | menu group name; should match the navigation.
- collab.ChatReports.count_* | "{{count}} reports, first {{ago}}" | es "…, la primera hace 5 min"; fr "…, le premier il y a 5 min"; pt "…, a primeira há 5 min" | relies on fmtAgo's wording.
- collab.LoungeChat.notIncluded | "The Lounge isn’t part of your membership yet." | keeps "The Lounge" at the start of the sentence in all three | the README keeps the Lounge as a place name.
- events.Kinds.Panel | "Panel" | es Panel; fr Table ronde; pt Painel | French "panel" is less natural than table ronde.
- events.Statuses.scheduled | "Going ahead" | es Se mantiene; fr Maintenu; pt Confirmado | status of a scheduled event.
- events.EventCard.ownerLabel, projects.ProjectCard.ownerLabel | "{{title}}’s" | "{{title}}" in es/fr/pt | passed to PageAdminPanel / PictureEditor (another area) as a possessive; other languages get the bare name, on the guess that those screens will write "la página de {{owner}}" / "la page de {{owner}}" / "a página de {{owner}}".
- projects.Stages.* | "Production", "Picture lock", "Rough cut" | es Rodaje / Montaje cerrado / Primer montaje; fr Tournage / Montage image figé / Premier montage; pt Filmagem / Corte final / Primeiro corte | a stage is typed by moderators; only these standard stages are translated, anything else shows as typed.
- perks.Kinds.gear | "Gear" | es Equipo; fr Matériel; pt Equipamento | es "equipo" also means team.
- connections.Row.asked | "Asked {{ago}}" | es Lo pidió {{ago}}; fr Demande reçue {{ago}}; pt Pediu {{ago}} | short status under a name.

## core

# Review: core group (namespace core: English worded by shared code in src/core)

Strings I was unsure of. Format: namespace.key | English | translation (es / fr / pt) | why.

- core.Tiers.*.name | "Filmmaker", "Talent", "Studio", "Collective+ Emerging" | kept in English everywhere | lead decision: plan names; only "Community" is translated (Miembro de la comunidad / Membre de la communauté / Membro da comunidade).
- core.Labels.audience.filmmakers | Collective+ Creator and up | Nivel Filmmaker en adelante / Niveau Filmmaker et plus / Nível Filmmaker em diante | follows the plan-name decision; collab.json still says "nivel Cineasta" etc. (collab group), so the two should be lined up.
- core.Tiers.perMonth | {{amount}}/mo | {{amount}}/mes / {{amount}}/mois / {{amount}}/mês | amount comes from fmtMoney, so es shows "9,99 US$/mes".
- core.Labels.stage.* | Assembly, Rough cut, Picture lock... | es Primer armado / Primer corte / Corte final de imagen; fr Ours / Premier montage / Montage image verrouillé; pt Primeira montagem / Primeiro corte / Imagem travada | post-production stage names vary by country; please check with an editor.
- core.Labels.insight.cinematography | Cinematography | Dirección de fotografía / Image / Fotografia | fr "Image" is the usual critique word; "Direction de la photographie" is the alternative.
- core.Labels.company.sales_agent | Sales agent | Agente de ventas / Vendeur international / Agente de vendas | fr industry term for film sales agents.
- core.Labels.sentiment.concern | Concern | Preocupa / À revoir / Preocupa | short pill labels next to "Works"/"Mixed".
- core.Skills.items.* | skill suggestions (Shot listing, Blocking, Focus pulling, Set dressing, ADR...) | see files | trade jargon; several kept as the English trade word (Steadicam, Gimbal, Foley, Self-tape, Motion graphics); software names never translated. Members save the suggestion in the language they pick it in.
- core.Skills.items.scriptEditing | Script editing | Edición de guion / Script doctoring / Revisão de roteiro | fr uses the common anglicism.
- core.Collab.roles.* | Role {{n}}: ... | Papel / Rôle / Papel {{n}} | "role" here is an acting part in a casting call.
- core.Guide.range | {{what}} must be a whole number from {{lo}} to {{hi}}. | "{{what}}: tiene que ser..." (same pattern fr/pt) | colon form avoids gender agreement with the field name.
- core.DemoAccounts.*.description | "{{name}}, approved for Indie Film Lab." etc. | worded without gendered adjectives (con acceso aprobado / accès approuvé / acesso aprovado) | names don't tell us gender.
- core.Operations.draftHelpText | the Support helper's starting help text | full translations | it's admin-editable content; "Start from draft" now inserts it in the admin's language. Menu names inside it (Configuración, Membresía, Gestionar facturación, Denunciar, Reportar un error) copied from the settings/billing/support files; check they still match.
- core.Billing.percentOff | {{n}}% off | {{n}} % de descuento / {{n}} % de réduction / {{n}}% de desconto | es/fr spacing before % per style; pt without.
- core.Fiscal.budget / Guide.spendLimit | dollar limits written in text | 10.000.000 US$ / 10 000 000 $ / US$ 10.000.000 | written out by hand in each language's format.

## feed

# Review: feed group (spaces, settings, feed, media, richtext, notifications, cardLayout)

Strings I was unsure of. Format: namespace.key | English | translations | why.

- spaces.SpacePage.tabs.About | About | es Información, fr Présentation, pt Sobre | TabList uses the tab name as the element id, so every tab name must be ONE word (no spaces); "Acerca de" / "À propos" were avoided for that reason.
- spaces.SpacePage.ownerLabel | {{space}}’s | es/fr/pt {{space}} | Possessive "X’s" has no equivalent; other languages give a noun phrase that follows "de"/"of" (see media.PictureEditor.*Description). Other areas passing ownerLabel should follow the same convention.
- feed.HomeAdmin.ownerLabel | the Home page’s | es la página de inicio, fr la page d’accueil, pt a página inicial | Same convention as above.
- media.PictureEditor.bannerDescription | The wide image across the top of {{owner}} page. | es La imagen ancha que va arriba de {{owner}}. / fr La grande image en haut de {{owner}}. / pt A imagem larga no topo de {{owner}}. | Depends on what ownerLabel other screens pass ("your" for profiles reads oddly after "de").
- spaces.visibility.* lowercased inside spaces.InvitePage.kindOfSpace | A {{kind}} Space … | es Un Espacio ({{kind}}) … | Put the kind in brackets so "solo miembros" etc. reads naturally after a noun.
- notifications.Text.reactions.* and feed.Reactions.* | Applause / Insightful / Love | es Aplausos/Revelador/Me encanta, fr Bravo/Éclairant/J’adore, pt Aplausos/Esclarecedor/Amei | Reaction names; should match wherever else reactions are named.
- notifications.Text.filmListed | …showing in the Screening room | es Sala de proyección, fr Salle de projection, pt Sala de projeção | Unsure whether "Screening room" is a place name to keep in English (like "the Lounge").
- notifications.Text.usageAlert* | Check Admin, Live. | es Admin, En vivo / fr Admin, Direct / pt Admin, Ao vivo | Must match the Admin group's name for the Live tab.
- notifications.Text.applicationCasting | casting call | es casting, fr casting, pt teste de elenco | Industry usage varies; pt "teste de elenco" vs "chamada de elenco".
- notifications.Text.joinAccepted (fr) | added you to their project team | vous a ajouté à l’équipe de son projet | French masculine "ajouté"/"identifié"/"invité"/"engagé" used as generic; no inclusive form.
- media.Stages.Production | Production | es Rodaje, fr Tournage, pt Filmagem | Used the shooting-phase words from the README instead of literal "Producción".
- media.Stages.Picture lock | Picture lock | es Montaje cerrado, fr Montage image verrouillé, pt Corte final fechado | Industry term; editors may prefer to keep "picture lock".
- feed.eventKinds.Meetup / Panel | Meetup / Panel | es Encuentro/Mesa redonda, fr Rencontre/Table ronde, pt Encontro/Painel | The Events area may name these differently; should be shared.
- feed.Welcome.homeFor | A home for <em>independent storytellers.</em> | es Un hogar para narradores independientes / fr Une maison pour les conteurs indépendants / pt Uma casa para contadores de histórias independentes | Marketing line; worth a native copywriter.
- feed.Welcome.welcomeBack (pt) | Welcome back, {{name}}. | Que bom ver você de novo, {{name}}. | "Bem-vindo de volta" is gendered; chose a neutral phrasing.
- settings.HandleSection.* | Handle | es Nombre de usuario, fr Identifiant, pt Nome de usuário | "Handle" has no single word; must match the Profiles/Onboarding areas.
- richtext.Case.title | Title Case | es Tipo Título, fr Majuscule À Chaque Mot, pt Iniciais Maiúsculas | No standard term; Word uses "Tipo Título" (es) and "Majuscule En Début De Mot" (fr).
- richtext.Embed.siteVideo (fr) | {{site}} video | Vidéo {{site}} | Word order differs; fine for brand names.
- cardLayout.Column.cards | {{column}} cards | es Tarjetas: {{column}} … | Column names come from StudioHome (not my area) and are still English there.
- spaces.JoinButton.tierUp | {{tier}} and up · Upgrade | es … · Mejorar plan, fr … · Évoluer, pt … · Fazer upgrade | "Upgrade" as a short button word; tier names come from core/billing (still English).

## insight

# Review: insight group (namespaces insight, live, reportCard, moderation)

Strings I was unsure of, one per line: namespace.key | English | translation(s) | why.

- insight.Sentiment.concern / Cell.concern | Concern | es "Reparo", fr "Réserve", pt "Ressalva" | "Concern" as a feedback tag; chose "reservation" words. "Preocupación"/"Inquiétude"/"Preocupação" are the literal options.
- insight.Sentiment.positive | Works | es/pt "Funciona", fr "Fonctionne" | a verb used as a tag; fr "Ça marche" is more natural speech but less tidy as a label.
- insight.Cell.split | Split | es/pt "Dividido", fr "Partagé" | means one viewer's own notes disagree.
- insight.Category.pacing | Pacing & Rhythm | es "Ritmo y tempo", fr "Rythme et tempo", pt "Ritmo e andamento" | the two English words overlap in all three languages.
- insight.Category.design | Production Design & Value | es "Dirección de arte y valores de producción", fr "Décors et valeur de production", pt "Direção de arte e valor de produção" | long; "production value" has no single industry word.
- insight.Category.cinematography | Cinematography | fr "Image" | French crews say "l'image"; "Photographie" is the alternative.
- insight.Category.engagement | Audience Engagement | fr "Adhésion du public" | "Engagement du public" is common but an anglicism.
- insight.FilmStage.Assembly | Assembly | fr "Ours", es "Ensamblaje", pt "Montagem inicial" | "ours" is the French edit-room term; may puzzle non-editors.
- insight.FilmStage.Picture lock | Picture lock | es "Montaje cerrado", fr "Montage image définitif", pt "Corte fechado" | no fixed equivalent; many crews just say "picture lock".
- insight.SubmitInsightDialog.title (and "cut" everywhere) | Share a rough cut | es "Comparte un primer corte", fr "Partager un premier montage", pt "Compartilhe um primeiro corte" | in French a later "cut" is called "version" throughout (fr "montage" also means Editing).
- insight.Audience.filmmakers | Collective+ Creator and up | es "Nivel Cineasta o superior", fr "Niveau Cinéaste et au-delà", pt "Nível Cineasta ou acima" | the README doesn't say whether the "Filmmaker" tier name stays in English like Collective+ Emerging.
- insight.Count.viewers | {{count}} viewers | es/pt "espectador(es)", fr "spectateur(s)" | generic masculine; gender-neutral options are clumsy.
- insight.ViewerView.private / filmmakerAsks | the filmmaker | es "la persona que hizo la película" / "Quien hizo la película", pt "quem fez o filme", fr "la personne qui a fait le film" | avoids gendered "el/la cineasta"; a little wordy.
- insight.Timeline.label | Timeline, {{length}} long | fr "Frise, durée {{length}}" | "frise chronologique" shortened.
- insight.SubmitInsightDialog.genrePlaceholder | Thriller | pt "Suspense" | es/fr keep "Thriller".
- live.Stage.replay (and every "replay") | Replay | es "Repetición", fr "Rediffusion", pt "Reprise" | pt could also be "Gravação"; es Latin America often says "Retransmisión".
- live.LivePage.savedWithReplay | ...under Live replays... | es "Repeticiones de directos", fr "Rediffusions", pt "Reprises das transmissões" | must match whatever the Resource Library team calls that section.
- live.LivePage.liveNow | Live now | es "En directo" | Latin American Spanish prefers "En vivo"; I used Spain's "directo" (and "vídeo") throughout. Pick one for the whole site.
- live.GoLiveDialog.goLive | Go live | es "Emitir en directo", fr "Passer en direct", pt "Entrar ao vivo" | button length.
- live.GoLiveDialog.paste | Paste a link from YouTube, ... (a “Join live” button). | full sentence translated | it used to read core/richtext SUPPORTED_LIVE_SITES; if that list changes, update this key too.
- live.SpaceMeetings.onNow | On now | pt "Acontecendo agora" | long for a status chip.
- live.Room.mute / unmute | Mute / Unmute | fr "Couper le micro" / "Réactiver le micro" | longer than English.
- live.CameraStage.cantPlayPass | This pass can’t play the stream. | fr "laissez-passer", es/pt "pase/passe" | "pass" means a streaming credential; maybe "accès" is clearer.
- reportCard.Page.title | Distributor report card | es "Valoraciones de distribuidoras", fr "Bulletin des distributeurs", pt "Boletim de distribuidoras" | "report card" is a US school metaphor; es dropped it.
- reportCard.Kind.sales_agent | Sales agent | fr "Vendeur international" | the French industry term; "agent de vente" is the literal one.
- reportCard.ScoreLine.workAgain | {{pct}}% would work again | es "volvería a trabajar con ellos", fr "retravailleraient avec eux" | singular/plural agreement with a percentage.
- moderation.Reasons.harassment.hint | ...pile-ons... | es "ataques en grupo", fr "acharnement", pt "linchamentos" | pt "linchamento virtual" is the usual term but strong.
- moderation.QueueItem.dismiss | Dismiss | fr "Classer sans suite" | formal; "Ignorer" is shorter.
- moderation.ReportDialog.* (report) | Report | es "Reportar/reporte", pt "Denunciar/denúncia", fr "Signaler" | es "denunciar" is also used; pt "denunciar" is what the big platforms say.

## location

# Review: location group (namespaces location, onboarding)

Strings I was unsure of. Format: key · English · es / fr / pt · why.

- French tone (whole `location` namespace and `onboarding.BasicsStep.locationNotSaved`) · — · uses "vous" · the brief asked for "tu", but every French file on the site (including `onboarding`, where the picker appears) uses "vous", as does the README. Switch both namespaces together if the site moves to "tu".
- location.LocationDialog.titleOwn, location.LocationPrompt.body, location.LocationPicker.label · "Where are you based?" / "Where you’re based" · ¿Dónde vives? / Où habitez-vous ? / Onde você mora? · "based" (where you work from) said as "where you live" so French needs no basé/basée agreement. A native speaker may prefer "¿Desde dónde trabajas?" or similar.
- location.LocationPicker.hint · "…like “Newark, NJ”…" · «Guadalajara, Jalisco» / « Lyon, France » / “Campinas, São Paulo” · local examples instead of Newark. Each one works with the search (narrowing by region name or country name). Brazilian state codes like "SP" don't narrow the search, so the full state name is used.
- location.LocationPicker.notListed (and the texts that quote it) · "My town isn’t listed" · Mi ciudad no aparece / Ma ville n’est pas dans la liste / Minha cidade não está na lista · "town" became "city" in all three (more natural); the quotes elsewhere repeat it exactly.
- location.LocationPicker.city · "City or town" · Ciudad o pueblo / Ville ou commune / Cidade · pt has no common short pair; "Cidade" alone covers towns in Brazilian usage.
- location.LocationPicker.region / WhereMembersAre.noRegion · "State or region" · Estado o región / État ou région / Estado ou região · French "État" fits the US, Brazil, Mexico; "province" is not mentioned.
- location.LocationPicker.credit · "City list from GeoNames, under CC BY 4.0." · licence credit, keep both links; fr uses "sous licence".
- location.WhereMembersAre.summary · "{{members}} in {{countries}}. Demo and AI accounts aren’t counted." · pt "não entram na conta" · idiomatic "aren't counted"; "não são contadas" is the literal alternative.
- location.LocationDialog.descriptionOther · "…noted in the Audit log…" · Registro de actividad / Journal d’audit / Registro de auditoria · uses the Audit Log section names already in admin.json.
- Country names (countries.ts) · e.g. "United States" · from Intl.DisplayNames in the language on screen (Estados Unidos / États-Unis / Estados Unidos) · browser-provided, so wording can vary slightly between browsers. The saved profile line ("City, Country" when there's no region) keeps the English country name, because it is stored text that every viewer sees. City and region names are never translated.

## misc

# Review: misc group (support, hero, fiscal, challenges, account, billing)

Strings I was unsure of. One line each: namespace.key | English | translation | why.

- challenges.Kinds.script_to_screen.label | Script to Screen | kept "Script to Screen" in es/fr/pt | treated as the yearly event's name (like Rough Cuts); translate if it should be ("Del guion a la pantalla", "Du scénario à l’écran", "Do roteiro à tela").
- challenges.ChallengesPage.eyebrow | Make | es "Crea", fr "Créer", pt "Crie" | one-word section eyebrow; imperative vs noun is a style call.
- challenges.Kinds.weekly.plural / monthly.plural | Weekly / Monthly | es "Semanales/Mensuales", fr "Hebdomadaires/Mensuels", pt "Semanais/Mensais" | filter buttons; English uses the singular form, translations use plural adjectives agreeing with "retos/défis/desafios".
- challenges.EntryCard.votes_one | {{count}} member’s vote | es "{{count}} voto de los miembros", fr "{{count}} vote des membres", pt "{{count}} voto dos membros" | possessive rephrased as "vote(s) of the members".
- challenges.EntryCard.forTitle | for {{title}} | pt "em {{title}}" | screen-reader suffix after "Vote"; "votar em" is the natural Portuguese verb pairing.
- fiscal.FiscalPage.title | Fiscal Sponsorship | es "Patrocinio fiscal", fr "Parrainage fiscal", pt "Patrocínio fiscal" | US nonprofit concept with no exact equivalent; check the legal wording the Collective wants to use.
- fiscal.FeeTerms.heading | Fee terms | es "Condiciones de la comisión", fr "Conditions de frais", pt "Condições da taxa" | the fiscal sponsor's admin fee; "comisión/frais/taxa" may need a lawyer's preferred term.
- fiscal.FiscalPage.eyebrow | The Collective | es "El Collective", fr "Le Collective", pt "O Collective" | kept "Collective" as the community's name.
- billing.AmbassadorBadge.label | Ambassador | es "Embajador", fr "Ambassadeur", pt "Embaixador" | program name; gendered in all three. Keep in English if it is a brand term.
- billing.MembershipSection.title | Membership | pt "Assinatura" | "Associação" is the formal word; "Assinatura" matches how paid tiers are sold in Brazil. fr "Adhésion", es "Membresía".
- billing.Words.trial_one/_other | {{count}}-day free trial | es "{{count}} días de prueba gratis", fr "Essai gratuit de {{count}} jours", pt "{{count}} dias de teste grátis" | uses a plural key so 1-day trials read correctly.
- billing.CheckoutDialog.skipsTrial | . A code skips the free trial. | fr ". Un code remplace l’essai gratuit." | sentence is glued after "20 % de réduction"; "remplace" reads better than a literal "saute".
- support.SupportChats.defaultHelper | Support helper | es "Asistente de soporte", fr "Assistant d’aide", pt "Assistente de suporte" | the AI helper's fallback name when the Super Admin hasn't set one.
- support.ChatDock.tabs.lounge | Lounge | kept "Lounge" in es/fr/pt | the Lounge is kept as a place name (README).
- support.ChatDock.loungeSub | One room for the whole community. Be kind. | fr "… Soyez bienveillant." | masculine generic; "Soyez bienveillant·e·s" if inclusive writing is wanted.
- hero.HeroSlidesButton.label / HeroSlidesDialog.description | … {{owner}} banner … | "del banner de {{owner}}" etc. | callers outside this area pass an English possessive ("Crew Call’s", "the Home page’s"), so non-English output reads "de Crew Call’s" until callers pass a plain name.
- hero.SlideForm.pictureOwner | this slide’s | es "de esta diapositiva", fr "de cette diapositive", pt "deste slide" | passed to PictureEditorDialog (media area) as ownerLabel; depends on how that component builds its sentence.
- hero.SettingsForm.fade | A fade | pt "Um fade" | "fade" is the usual editing word in Brazil; "Um esmaecimento" is the dictionary form.
- account.AcceptInvitePage.title | You’re invited to the Indie Film Collective | fr "Vous êtes invité à rejoindre l’Indie Film Collective" | masculine generic with "vous"; pt "Você foi convidado" likewise.
- account.SignInPage.eyebrow | Welcome back | es "Qué bueno verte de nuevo", pt "Que bom ver você de novo" | avoids the gendered "Bienvenido/Bem-vindo".
- account.PasswordField.done | : done | fr " : respectée" | French puts a space before the colon; the string is appended to the rule text.
- es (all six namespaces) | Settings / Add / Press | "Configuración", "agregar", "presiona" | switched to Latin American Spanish per the lead note; "Configuración" matches common:settings.

## outreach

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

## people-projects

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

## people

# Review: people (community, profiles, taxonomy)

Strings I was unsure of. One line each: namespace.key, the English, my translation (es / fr / pt), why.

- taxonomy.roles.* — role names are masculine generic forms (Director, Productor, Réalisateur, Diretor...); members can't pick a feminine form except Actor/Actress. A native speaker may prefer inclusive or paired forms.
- taxonomy.roles.host — "Host or Presenter" — Presentador / Présentateur / Apresentador — fr "Animateur" would clash with the animator role, so the presenter sense only.
- taxonomy.roles.animator — "Animator" — Animador / Animateur / Animador — fr "Animateur" can also mean a host; kept because it's the usual animation title.
- taxonomy.roles.dop — "DoP" — DoP in all three — kept the English abbreviation; "Cinematographer" carries the local title (Director de fotografía / Chef opérateur / Diretor de fotografia), so the two roles stay distinguishable.
- taxonomy.roles.line-producer / production-manager — "Line Producer" / "Production Manager" — fr Directeur de production / Régisseur général — French crew titles don't map one to one onto the US ones.
- taxonomy.roles.location-manager — "Location Manager" — Jefe de locaciones / Régisseur d’extérieurs / Produtor de locação — es "locaciones" is Latin American; Spain says "localizaciones".
- taxonomy.roles.gaffer / best-boy — "Gaffer" / "Best Boy" — es and pt keep the English words (common on Latin American sets); fr Chef électricien / Sous-chef électricien.
- taxonomy.roles.wardrobe — "Wardrobe" — Vestuario / Habilleur / Guarda-roupa — es is the department name, fr the person.
- taxonomy.roles.editor — "Editor" — Editor / Monteur / Editor — pt could be "Montador" (traditional film title).
- taxonomy.roles.motion-graphics — "Motion Graphics" — Motion graphics / Motion design / Motion graphics — industry uses the English term.
- taxonomy.groups.above-the-line / below-the-line.label — "Above-the-Line" / "Below-the-Line" — kept in English in all three: the industry uses the English terms; please confirm.
- taxonomy.departments.camera — "Camera" — Cámara / Image / Câmera — French crews call the camera department "Image".
- taxonomy.sections.headshots.label — "Headshots" — Retratos / Portraits / Fotos de rosto — no single standard word; "headshots" is also used as is.
- taxonomy.sections.demo-reel / acting-reel.label — "Demo reel" / "Acting reel" — Reel de trabajo / Bande démo / Reel de trabalho, and Reel de actuación / Bande démo de jeu / Reel de atuação — "reel" is common in es/pt.
- taxonomy.options.score — "Score" — Música original / Musique originale / Trilha sonora — es could also be "Banda sonora".
- taxonomy.errors.* — role "rol" (es), "rôle" (fr), "função" (pt) — pt-BR "função" rather than "papel" (papel = an acting part).
- community.labels.union.equity — "Equity" — kept as the union's name in all three.
- community.labels.experience.head_of_department — "Head of department" — Jefe de departamento / Chef de poste / Chefe de departamento — fr "chef de poste" is the set term.
- community.ResourcesPage.intro / ResourceDialog.fileNamePlaceholder — "Sweat Equity Agreement", "Actor’s Bill of Rights" — document names kept in English in the intro; the file-name example is half translated ("Acuerdo de Sweat Equity.pdf"). Joseph may want the documents' own translated titles.
- community.ActorsCrewPage.gate* / ListingEditor.description — tier names "Filmmaker", "Talent", "Collective+ Emerging" — kept in English as plan names; only Collective+ Emerging is on the README's keep-in-English list, so please confirm Filmmaker and Talent.
- community.ActorsCrewPage.title — "Actors & Crew" — Actores y equipo / Comédiens et techniciens / Atores e equipe — fr "techniciens" is how French crews are called.
- community.ListingEditor.titleEdit etc. — "listing" — ficha / fiche / anúncio — pt "anúncio" sounds a little commercial; "perfil" would clash with the profile.
- community.DiscussionsPanel.active — "active {{time}}" — actividad {{time}} / active {{time}} / atividade {{time}} — reads "actividad hace 5 min"; short but a little terse.
- community.EventRsvp.goingButton — "Going" — Voy / J’y vais / Vou — button in the first person.
- community.SearchPage.placeholder — example searches changed per language (#cortos, « chef électricien », #curtas) so they make sense; "Tráfico" kept (a title).
- community.labels.resourceCategories.releases — "Releases and permissions" — Autorizaciones y permisos / Autorisations et cessions de droits / Autorizações e permissões — legal wording.
- profiles.ProfilePage.ownerYour / ownerOf — "your" / "{{name}}’s" — tu / votre / seu and "de {{name}}" — this fragment is passed into the picture editor's sentences (features/media), which build "The wide image across the top of {owner} page"; it only reads right once that area uses its own placeholders.
- profiles.MembersPage.allOf — "All {{group}}" — Todos: {{group}} / Tous : {{group}} / Todos: {{group}} — avoids gender agreement with the group name.
- profiles.BasicsFields.handle — "Handle" — Nombre de usuario / Identifiant / Nome de usuário.
- profiles.BasicsFields.pronounsPlaceholder — "she/her, he/him, they/them…" — ella, él, elle… / elle, il, iel… / ela/dela, ele/dele, elu/delu… — neopronouns (elle, iel, elu) are used but not universal.
- profiles.RoleSlotPicker.nowYour / addedAs / choosing — "{{role}} is now your {{slot}}." — pt uses "sua" because "função" is feminine; es "tu", fr "votre".
- profiles.StartChat.aiWrites — "An AI writes the replies." — kept as its own sentence (shown only while the AI tag is on), not common:aiReplies, because the guides test expects it to disappear when the tag is off.
- es (all files) — Latin American Spanish per the lead note: "agregar" (not "añadir"), "video", "en vivo", "locaciones", "sonidista".

## shell

# Review: shell group (app, outreach, lab, onboarding, misc, services, emails)

Strings I was unsure of. One line each: namespace.key, English, my translation(s), why.

- app.Modules.casting, "Casting calls", es/fr "Castings", pt "Testes de elenco": "casting" is the everyday word in es/fr; pt uses "teste de elenco" (could also be "Chamadas de elenco").
- app.Modules.connections, "Connections", es "Contactos", fr "Relations", pt "Conexões": should match whatever the Connections area uses.
- app.Modules.jobs, "Job board", es "Bolsa de trabajo", fr "Offres d’emploi", pt "Vagas": short menu names, not literal.
- app.Modules.lounge, "Lounge": kept as a place name, per the README.
- app.Modules.fiscal, "Fiscal Sponsorship", es "Patrocinio fiscal", fr "Parrainage fiscal", pt "Patrocínio fiscal": US nonprofit concept with no exact equivalent; a native speaker may prefer keeping the English.
- app.BuildInfo.env.staging, "Staging", es "Pruebas", fr "Préproduction", pt "Homologação": technical; staff-only label.
- app.AppShell.tagline, "...where independent storytellers belong...", es "encuentran su sitio", fr "trouvent leur place", pt "se sentem em casa": "belong" has no one-word verb.
- app.AppShell.joinFree, "Join free", fr "Inscription gratuite": a noun reads better on a French button than "Rejoindre gratuitement".
- misc.NotFound.title, "That scene was cut", es "Esa escena quedó fuera del corte final", fr "Cette scène a été coupée au montage", pt "Essa cena foi cortada": film pun kept where it works.
- misc.ModuleGate.off etc., "{{label}} is switched off", es "La sección {{label}} está desactivada" (same pattern in fr/pt): "La sección/La section/A seção" avoids the gender of each page name.
- misc.ModuleGate.names.resources, "the resource library" (lower case in English, as before): capitalised in es/fr/pt since it always follows "La sección …".
- misc.ModuleGate.upgrade, "Upgrade", es "Mejorar plan", fr "Changer de formule", pt "Fazer upgrade": should match the billing area's word.
- misc.ModuleGate.higherTier, "a higher tier", es "un nivel superior", fr "une formule supérieure", pt "um plano superior": tier wording should match billing.
- services.HumanCheck.label, "Human check", es "Comprobación de persona", fr "Vérification humaine", pt "Verificação humana": Cloudflare's own widget uses its own words.
- onboarding.BasicsStep.locationPlaceholder, "Brooklyn, NY", es "Ciudad de México", fr "Paris", pt "São Paulo, SP": a local example in each language.
- onboarding.BasicsStep.pronounsPlaceholder, "she/her, he/him, they/them…", es "ella, él, elle…", fr "elle, il, iel…", pt "ela/dela, ele/dele, elu/delu…": neutral pronouns (elle, iel, elu) are newer usage.
- onboarding.Steps.cover.intro, "A still from your work", es "Un fotograma", fr "Un photogramme", pt "Um still": pt film crews say "still".
- onboarding.Finished.eyebrow, "Welcome in", es "Te damos la bienvenida", pt "Boas-vindas": gender-neutral welcomes.
- outreach.NewsletterPanel.title, "Newsletter", es "Boletín", fr/pt "Newsletter": fr and pt commonly keep the English word.
- outreach.NewsletterPanel.failed_*, ", {{count}} couldn’t be delivered": starts with a comma because it is joined to "Sent to X of Y".
- outreach.NewsletterPanel.daysLeft_*, ". About {{count}} more days at {{cap}} a day": starts with ". " for the same reason.
- outreach.Unsubscribe.doneTitle, "You’re unsubscribed", es "Te diste de baja", fr "Vous êtes désabonné", pt "Inscrição cancelada": fr is masculine by default; pt avoids gender.
- outreach.NewsletterPanel.pushNoKeys, "App ID and App API key": OneSignal's own field names kept in English.
- lab.LabPage.previews.workshop.title, "Shoot With What You Got": kept in English in every language as the Lab's motto and workshop name (the intro paragraph translates it).
- lab.LabPage.previews.challenge.title, "One Location, One Light", es "Una locación, una luz": "locación" is Latin American film usage; Spain says "localización".
- lab.LabPage.testimonials.*.who, "Lab member, editor" / "Lab member, director", es "editora"/"director", fr "monteuse"/"réalisateur", pt "montadora"/"diretor": sample quotes; I picked one gender for each, since the words are gendered.
- lab.LabPage.inside.resources.body, "Sweat Equity Agreement": kept as the document's name.
- lab.ApplicationForm.errors.*: the form's validation messages come from core/lab/applicationSchema.ts in English; the form maps them to these keys by field (the English stays as the fallback).
- lab.ApplicationForm.interests.*: the options are stored in English (database values); only their labels are translated.
- lab.ApplicationStatus.invitedBy, "invited by {{name}}", es "invitación de {{name}}", pt "convite de {{name}}": avoids gendered "invitado/a".
- Emails (supabase/functions/_shared/emailWords.ts), greetings: es "Hola, {name}:", fr "Bonjour {name},", pt "Olá, {name},": letter conventions in each language.
- Emails, tier names: es "Talento / Cineasta / Estudio", fr "Talent / Cinéaste / Studio", pt "Talento / Cineasta / Estúdio" ("Collective+ Emerging" kept): should match whatever the billing area uses.
- Emails, "Community tier", es "Miembro de la comunidad", fr "Membre de la communauté", pt "Membro da comunidade": should match billing.
- Emails, guide AI label " (AI)": es/fr/pt " (IA)"; the AI footer says the guide is an AI in every language.
- Emails, admin place names ("Admin, Support", "Admin, Health", "Settings, Notifications"): translated as es "Admin, Soporte / Estado / Configuración, Notificaciones", fr "Admin, Assistance / État / Paramètres", pt "Admin, Suporte / Saúde / Configurações": they must match the Admin and Settings areas' tab names once those are translated.
- Emails, Joseph's first person: pt "eu mesmo leio" is masculine (Joseph); fine as he writes them.
- Spanish is Latin American throughout (lead, 2026-11-16): "agregar", "Configuración", "celular", "Administrar", "Te extrañamos".

## studio

# Studio wording: strings to double-check

- studio.Nav.casting / studioDiscover.V2.kinds.casting: "Casting Calls" / "Casting call". es "Convocatorias de casting", fr "Appels à casting", pt "Chamadas de elenco". pt could also be "Testes de elenco"; please check which one Brazilian members use.
- studioDiscover.Page.tiles.jobs.label / Page.jobBoard: "Job Board". es "Bolsa de trabajo", fr "Offres d’emploi", pt "Vagas". These are not word-for-word; I chose the name each audience usually uses for a jobs page.
- studio.Nav.above-the-line / below-the-line: "Above-the-Line" / "Below-the-Line". Kept in English in every language because it is industry jargon. The group descriptions explain what it means.
- studio.Hero.welcomeBack: "Welcome back, <em>{{name}}.</em>". es "Qué bueno verte de nuevo", fr "Bon retour", pt "Que bom ter você de volta". This is a warm, natural greeting, not a literal one.
- studioOpportunities.labels.dept.production: "Production" (crew department). es "Equipo de producción", fr "Régie", pt "Equipe de produção". "Producing" is a separate key ("Producción"/"Production"/"Produção"), so this one needed a different word.
- studioOpportunities.labels.roleKind.featured: "Featured" (casting role type). es "Destacado", fr "Rôle secondaire marquant", pt "Destaque". There is no standard equivalent outside US casting.
- studioEvents.Card.range: "{{start}} – {{end}}, {{year}}". fr drops the comma ("{{start}} – {{end}} {{year}}") because French dates don't use one.
- studioMembers.Page.allGroup: "All {{group}}". es/pt "{{group}}: todos", fr "{{group}} : tous". Rearranged because "Todos {{group}}" would need gender agreement with a group name we can't predict.
- studioOpportunities.Parts.applied: "Applied {{date}}". es "Postulación del {{date}}", fr "Candidature du {{date}}", pt "Candidatura em {{date}}". This reads well only if {{date}} is a day, which it is today.
- studioProfile.Page.your / Page.theirs and studioLounge.More.owner: "your" / "{{name}}’s". es "tu"/"{{name}}", fr "votre"/"{{name}}", pt "seu"/"{{name}}". These get passed as ownerLabel into admin/hero components outside this area, and those components still build English sentences around them ("Edit slides for … banner"). Whoever translates those components should take a whole name instead of a possessive.
- studioDiscover.Sections.members / studioProfile.Panels.srRoles etc.: words with a leading space (" members", " roles") are glued after a number or link text. The order works in es/fr/pt but they are fragments.
- studioDiscover.Sections.rolesOpen: " • {{count}} roles open". No _one/_other forms, because the English key has none (the count is almost always more than 1). Add plural keys if a single open role ever shows.
- Names kept in English everywhere: The Lounge, Indie Film Lab, Rough Cuts, Spotlight, Collective+ Emerging, Filmmaker/Talent tiers, Studio. Spanish/Portuguese articles sit around them ("el Indie Film Lab", "do The Lounge"), which can sound a bit odd.
- studioLounge.Side.labTitle: "INDIE FILM LAB" is uppercase in the source text rather than through CSS; kept as is.
- studioProfile.Overview.reel: "Reel". fr uses "Bande démo" (the usual French term); es/pt keep "Reel", which is common in Latin American and Brazilian production.

## SA-001 View as roles (drafts, Dec 22, 2026)

- app.ViewAs.rolesLabel / role_moderator / role_sponsor / role_space_admin: "Roles", "Moderator", "Sponsor", "Space Admin". Drafts, not reviewed by a native speaker. es "Funciones"? kept "Roles"; "Admin. del Espacio" is abbreviated to fit the menu; fr "Sponsor" (common in French) rather than "Commanditaire"; pt "Admin do Espaço".

## The eleven newer languages (LANG-015, Dec 23, 2026)

Translated by Claude, not by a native speaker, and switched off until a Super Admin turns them on. Each needs a native speaker's read-through first. Its strings to check are in its own file:

### Arabic (العربية): needs a native speaker

See `review/lang-ar.md`.

### German (Deutsch): needs a native speaker

See `review/lang-de.md`.

### Hindi (हिन्दी): needs a native speaker

See `review/lang-hi.md`.

### Italian (Italiano): needs a native speaker

See `review/lang-it.md`.

### Japanese (日本語): needs a native speaker

See `review/lang-ja.md`.

### Korean (한국어): needs a native speaker

See `review/lang-ko.md`.

### Russian (Русский): needs a native speaker

See `review/lang-ru.md`.

### Thai (ไทย): needs a native speaker

See `review/lang-th.md`.

### Tagalog (Tagalog): needs a native speaker

See `review/lang-tl.md`.

### Vietnamese (Tiếng Việt): needs a native speaker

See `review/lang-vi.md`.

### Chinese (Simplified) (简体中文): needs a native speaker

See `review/lang-zh.md`.

## Persian (LANG-016, Dec 31, 2026)

Translated by Claude, not by a native speaker, and switched off until a Super Admin turns it on. See `review/lang-fa.md`.

On the same day the eleven newer languages got the words that had come in since Dec 25: the emails to a member who was away
(`notice.*` in `cloudflare/data/src/words/`), the pilot program's screens, the project page, the side menu, sign-in, and the
message shown when the page can't load (`index.html`). A native speaker reading one of them should read those too.
