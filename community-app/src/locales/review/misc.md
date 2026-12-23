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
- billing.MembershipSection.choosePlan / comingSoon / notAvailable / youKeepIt (PLUS-002, Dec 22, 2026, drafts) | Choose a path · Coming soon · Not available yet. · You keep {{tier}}. It isn’t open to new members yet. | es "Elige un camino", fr "Choisir un parcours", pt "Escolha um caminho" | "path" is the owner's word for a membership choice; "camino/parcours/caminho" are literal, a native speaker may prefer "opción/formule/opção". Level names stay in English.
- support.Calls.move / moveHint (MSG-004, Dec 22, 2026, drafts) | Move the call window · Drag to move the call window, or use the arrow keys. Double click, double tap or press Enter to put it back. | es "teclas de flecha", "Intro"; fr "touches fléchées", "Entrée"; pt "teclas de seta", "Enter" | read by screen readers and shown on hover; a native speaker may shorten it.
- support.Calls.silence / silenced (MSG-004, Dec 22, 2026, drafts) | Silence · Sound off. The call is still ringing. | es "Silenciar el tono", fr "Couper la sonnerie", pt "Silenciar o toque" | a button that stops the ringtone without declining the call.
- live.GoLiveDialog.offCamera (LIVE-003, Dec 22, 2026, drafts) | Going live from your camera isn’t set up yet. Choose “A stream or meeting link” instead. | es, fr, pt quote the label of the first choice (GoLiveDialog.kindLink) | keep the quoted words the same as that label if it changes.
- support.Calls add…, group…, others, notAdded, didntJoin, joined, leftCall (MSG-003, Dec 22, 2026, drafts) | Add people, Group call, "{{names}} can’t be added right now." and the rest | es, fr, pt | the refusal must stay neutral: it never says why, so a block can’t be read from it. fr/pt "Muted" is worded about the microphone to avoid a gendered adjective; es "Silenciado" is masculine generic.
