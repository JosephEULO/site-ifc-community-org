# Russian (Русский): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Russian ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Russian | why it is unsure.

- `community:ListingEditor.titleEdit` | Your Actors & Crew listing | Ваша анкета в разделе «Актёры и съёмочная группа» | listing as анкета
- `studioProjects:Details.pay.sweat_equity` | Sweat equity | Трудовой вклад | sweat equity
- `auditions:Details.abor` | The poster agreed to the Actor’s Bill of Rights for anyone cast from this call. | Автор кастинга обязуется соблюдать «Билль о правах актёра» для всех, кого возьмут на роли. | agreement names
- `studio:Members.featured` | Featured Members | Рекомендуемые участники | featured
- `auditions:Editor.sides` | Sides | Текст сцен | sides
- `auditions:Review.callback` | Callback | Повторные пробы | callback
- `core:Labels.stage.pictureLock` | Picture lock | Монтаж утверждён | picture lock: ask an editor
- `spaces:GreenRoom.title` | {{name}}’s Green Room | Гримёрка: {{name}} | Green Room lines avoid case and gender
- `badges:names.fellow_starter` | Usher | Билетёр | badge names (2961 to 2969)
- `lab:LabPage.previews.workshop.title` | Shoot With What You Got | Снимайте на то, что есть | Joseph’s slogan
- `memberActions:levels.4.long` | Hidden at once and can’t sign in while a person reviews it. For threats, sexual misconduct, unsafe-work pressure and hate speech. | Аккаунт сразу скрывается, и войти нельзя, пока человек проверяет случай. За угрозы, недопустимое сексуальное поведение, принуждение к небезопасной работе и язык вражды. | hate speech and misconduct: strength
- `chapters:Meetup.when` | {{week}} {{weekday}} of the month, {{time}} | {{weekday}}, {{week}} в месяце, {{time}} | weekday of the month
- `chapters:Leadership.stepIn` | Step in | Возьмусь | step in
- `chapters:Leadership.stepDown` | Step down | Уйти с роли | step down
- `builder:how.reward` | {{level}}: {{count}} months of paid membership on the reward path you choose, once the team approves it. | {{level}}: {{count}} месяц платного членства по выбранному вами пути наград, когда команда сайта его одобрит. | reward path, literal
- `admin:InvitationCard.timeline.opens` | {{count}} opens · last {{when}} | Последнее открытие {{when}} | hides the count for 21, 31 and so on
- `emails and push: layout.digestHeading` | Hi {{n}}, we saved you a *seat* | {{n}}, мы заняли вам *место* | greeting dropped
- `emails and push: mail.guideFooter` | This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide. | Это письмо написал ИИ-гид сообщества Collective, а не человек. Вы получили его, потому что в разделе «Настройки», «Гид сообщества» включено «Разрешить гиду писать мне на почту». | names a setting

## Counts to check

These English phrases drop the number for exactly 1 ("Once", "You skipped one step"). In Russian the same form is used for 21, 31, 41 ..., so it needs {{count}}. Run
`node scripts/check-i18n.mjs --warnings` for the ones that still leave the number out:
`admin:Onboarding.invitedOn`, `admin:Onboarding.mail.opens`, `admin:Onboarding.mail.times`,
`admin:InvitationCard.timeline.opens`, `admin:InvitationCard.insights.lastOf`, `onboarding:Finished.skipped`.
