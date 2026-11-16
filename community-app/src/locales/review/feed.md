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
- settings.Layouts.*.label | Studio / Calm / Classic | Studio kept; es Calma/Clásico, fr Calme/Classique, pt Calmo/Clássico | Layout names; unsure if they're product names to keep in English.
- richtext.Case.title | Title Case | es Tipo Título, fr Majuscule À Chaque Mot, pt Iniciais Maiúsculas | No standard term; Word uses "Tipo Título" (es) and "Majuscule En Début De Mot" (fr).
- richtext.Embed.siteVideo (fr) | {{site}} video | Vidéo {{site}} | Word order differs; fine for brand names.
- cardLayout.Column.cards | {{column}} cards | es Tarjetas: {{column}} … | Column names come from StudioHome (not my area) and are still English there.
- spaces.JoinButton.tierUp | {{tier}} and up · Upgrade | es … · Mejorar plan, fr … · Évoluer, pt … · Fazer upgrade | "Upgrade" as a short button word; tier names come from core/billing (still English).
