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
