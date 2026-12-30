# Review: conduct (Kindness Code card), KC-002

Machine-written translations added with Kindness Code Version 2 (switch kindness_code_v2, off). Please have a native
speaker check them before the switch is turned on. One line each: namespace.key | English | translation | why.

- conduct.Card.subtitle | The Indie Film Collective Code of Conduct | es "El Código de Conducta del Indie Film Collective", fr "Le Code de conduite de l’Indie Film Collective", pt "O Código de Conduta do Indie Film Collective" | now the same words as Page.subtitle in each language (was "… Member Code of Conduct").
- conduct.Agree.updatedHeading | We’ve updated the Kindness Code. | es "Actualizamos el Kindness Code.", fr "Nous avons mis à jour le Kindness Code.", pt "Atualizamos o Kindness Code." | shown to members who agreed to version 1; "Kindness Code" kept in English as the Code's name, like the other conduct strings.
- conduct.Agree.updatedIntro | This is version {{version}}. It now explains the AI Moderator, the five levels, appeals, hibernation and what deletion means. … | es/fr/pt as in the files | "Moderador IA" / "Modérateur IA" / "Moderador de IA" and "hibernación" / "mise en veille" / "hibernação" follow memberActions.json; fr "recours" and pt "recursos" for appeals.

## KC-004 (Kindness Code in four cards, switch kindness_cards_split, off)

Three new machine-written lines for the four-card agree screen; every other word on the cards is the existing text.

- conduct.Steps.progress | Step {{step}} of {{total}} | es "Paso {{step}} de {{total}}", fr "Étape {{step}} sur {{total}}", pt "Passo {{step}} de {{total}}" | read aloud as the card changes ("Step 2 of 4").
- conduct.Steps.next | Next | es "Siguiente", fr "Suivant", pt "Próximo" | the button to the next card.
- conduct.Steps.back | Back | es "Atrás", fr "Retour", pt "Voltar" | the button to the card before.

## KC-004 addendum (Listen buttons on the four cards)

Four new machine-written lines. The recordings are the owner reading the cards in English, so the es/fr/pt button words
say the audio is in English.

- conduct.Listen.listen | Listen | es "Escuchar (en inglés)", fr "Écouter (en anglais)", pt "Ouvir (em inglês)" | the button's visible word while stopped.
- conduct.Listen.pause | Pause | es "Pausa", fr "Pause", pt "Pausar" | the button's visible word while playing.
- conduct.Listen.label | Listen to this card read by Joseph | es "Escuchar esta tarjeta leída por Joseph (en inglés)", fr "Écouter cette carte lue par Joseph (en anglais)", pt "Ouvir este cartão lido por Joseph (em inglês)" | the button's name read aloud (it starts with the visible word); "Joseph" is the owner's first name.
- conduct.Listen.transcript | Read transcript | es "Leer la transcripción (en inglés)", fr "Lire la transcription (en anglais)", pt "Ler a transcrição (em inglês)" | opens the recording's exact words (English) under the button.

### KC-004 addendum, owner follow-up (Dec 20, 2026): the button says only "Listen"

Owner: "I don't want any label on the button other than listen in that language... Take that label off completely."
conduct.Listen.label is removed (the button's name is its visible word), and the button words no longer say the
recording is in English (per-language recordings are planned). conduct.Listen.transcript is unchanged.

- conduct.Listen.listen | Listen | es "Escuchar", fr "Écouter", pt "Ouvir" | the button's word, and its whole name, while stopped.
- conduct.Listen.pause | Pause | es "Pausa", fr "Pause", pt "Pausar" | the button's word, and its whole name, while playing.

## KC-007 addendum (Dec 21, 2026): cards 1 and 2 restyled to the owner's mockups

Six new machine-written lines (drafts; please have a native speaker check). Card 1's old eyebrow, subtitle, "where" line
and intro line are no longer shown on the four cards (the single card still uses them); the owner approved the new wording.

- conduct.Steps.header | Before you join | es "Antes de unirte", fr "Avant de nous rejoindre", pt "Antes de entrar" | the header bar on every card.
- conduct.Steps.eyebrow | Indie Film Collective | kept in English in every language (the name) | card 1's gold eyebrow.
- conduct.Steps.subtitle | Our code of conduct guides how we treat each other on set, at events, online and in private messages. | es "Nuestro código de conducta guía cómo nos tratamos en el set, en los eventos, en línea y en los mensajes privados.", fr "Notre code de conduite guide la façon dont nous nous traitons sur le tournage, lors des événements, en ligne et dans les messages privés.", pt "Nosso código de conduta orienta como tratamos uns aos outros no set, nos eventos, online e nas mensagens privadas." | card 1's subtitle.
- conduct.Steps.count | {{step}} of {{total}} | es "{{step}} de {{total}}", fr "{{step}} sur {{total}}", pt "{{step}} de {{total}}" | the footer's visible counter (the read-aloud one is still Steps.progress).
- conduct.Steps.valuesTitleTop / valuesTitleBottom | What we / stand for | es "Lo que" / "defendemos", fr "Nos" / "valeurs", pt "O que" / "defendemos" | card 2's title in two parts (the second in gold italic); together they equal Card.valuesTitle in each language.

### KC-007 addendum, card 4 and the link (Dec 21, 2026)

Card 4 restyled to the owner's mockup; its words come from the mockup (owner-approved). The four cards' link is now
lowercase "code" (the owner's mockups); the single card keeps Card.fullCode. Six new machine-written lines (drafts):

- conduct.Steps.fullCode | Read the full code | es "Leer el código completo", fr "Lire le code complet", pt "Ler o código completo" | the link on the four cards.
- conduct.Steps.lookTitleTop / lookTitleBottom | We look out for / each other. | es "Nos cuidamos" / "unos a otros.", fr "Nous veillons" / "les uns sur les autres.", pt "Cuidamos" / "uns dos outros." | card 4's title (the second part in gold italic).
- conduct.Steps.lookBody | If you see someone being mistreated, speak up or report it. You can report privately. A real person reads every report, and no one is ever punished for reporting in good faith. | es "Si ves que alguien recibe malos tratos, alza la voz o repórtalo. Puedes reportarlo en privado. Una persona real lee cada reporte, y nadie recibe nunca una sanción por reportar de buena fe.", fr "Si vous voyez quelqu’un être maltraité, prenez la parole ou signalez-le. Vous pouvez le signaler en privé. Une vraie personne lit chaque signalement, et personne n’est jamais sanctionné pour un signalement fait de bonne foi.", pt "Se você vir alguém sendo maltratado, fale ou denuncie. Você pode denunciar em privado. Uma pessoa de verdade lê cada denúncia, e ninguém é punido por denunciar de boa-fé." | card 4's report line.
- conduct.Steps.agreeNote | Every member must agree to the Kindness Code. If it’s not for you, that’s okay. We wish you every success with your work. | es "Todos los miembros deben aceptar el Kindness Code. Si no es para ti, no pasa nada. Te deseamos mucho éxito con tu trabajo.", fr "Chaque membre doit accepter le Kindness Code. Si ce n’est pas pour vous, ce n’est pas grave. Nous vous souhaitons beaucoup de succès dans votre travail.", pt "Todo membro precisa aceitar o Kindness Code. Se não for para você, tudo bem. Desejamos muito sucesso no seu trabalho." | the note in card 4's panel ("Kindness Code" kept in English as in Agree.note).
- conduct.Steps.versionNote | Version {{version}} · If the Code changes, we’ll ask you to agree to the new version. | es "Versión {{version}} · Si el Código cambia, te pediremos que aceptes la nueva versión.", fr "Version {{version}} · Si le Code change, nous vous demanderons d’accepter la nouvelle version.", pt "Versão {{version}} · Se o Código mudar, vamos pedir que você concorde com a nova versão." | under the tick box on card 4.

### KC-008, the owner's final card mockups (Dec 21, 2026)

The four cards follow kc1v2 to kc4v2 and the 5 + 5 card 3 list (owner-approved wording; no dashes). Removed: Steps.next,
Steps.header, Steps.subtitle (card 1 now has two paragraphs) and Listen.transcript ("Read transcript" is gone). Machine-written
drafts in es, fr and pt for a fluent reviewer:

- conduct.Steps.body1 / body2 | card 1's two paragraphs | drafts in es, fr, pt (the conduct.json files).
- conduct.Steps.continue | Continue | es "Continuar", fr "Continuer", pt "Continuar" | the gold button on cards 1 to 3.
- conduct.Steps.readTime | 1 min read | es "1 min de lectura", fr "1 min de lecture", pt "1 min de leitura" | after "n of 4" on cards 1 to 3.
- conduct.Steps.dosTitleTop / dosTitleBottom | Dos and / Don’ts | es "Qué hacer y" / "qué no", fr "À faire et" / "à ne pas faire", pt "O que fazer e" / "o que não fazer" | card 3's title.
- conduct.Steps.doTitle / dontTitle | Do / Don’t | es "Sí" / "No", fr "À faire" / "À ne pas faire", pt "Fazer" / "Não fazer" | card 3's two headings.
- conduct.Steps.do.* / dont.* | the 5 Dos and 5 Don'ts | drafts in es, fr, pt.
- conduct.Steps.lookBody | If you see someone mistreated, speak up or report it privately. A real person reads every report, and no one is ever punished for reporting in good faith. | drafts updated in es, fr, pt.
- conduct.Steps.agreeJoin | Agree & Join | es "Aceptar y unirme", fr "Accepter et rejoindre", pt "Aceitar e entrar" | card 4's button for a member agreeing for the first time (re-agreeing keeps Agree.agree).
