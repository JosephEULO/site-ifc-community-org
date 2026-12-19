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
