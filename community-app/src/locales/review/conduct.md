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
