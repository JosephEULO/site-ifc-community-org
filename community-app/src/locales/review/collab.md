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
