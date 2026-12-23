# Tagalog (Tagalog): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Tagalog ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Tagalog | why it is unsure.

- `core:Labels.sentiment.concern` | Concern | Concern | Concern kept in English
- `crews:gear.signOut` | Sign out | Kunin | gear out
- `crews:gear.signIn` | Sign in | Isauli | gear back
- `crews:roles.producer` | Producer (Crew Lead) | Producer (Crew Lead) | Producer as the crew title
- `challenges:Phase.judging` | Judging | Pinipili ang mga panalo | judging
- `badges:names.fellow_starter` | Usher | Usher | badge names (2961 to 2969)
- `richtext:Case.upper` | UPPERCASE | MALALAKING TITIK | text-case menu (2401 to 2403)
- `auditions:Apply.slated` | I slated my name and the role at the start of my tape | Sinabi ko ang pangalan ko at ang role sa simula ng tape ko (slate) | slate
- `auditions:Review.confirmed` | Slated and confirmed 18+ | Nag-slate at kinumpirmang 18+ | slate
- `lab:LabPage.previews.workshop.title` | Shoot With What You Got | Mag-shoot Gamit Kung Ano ang Mayroon Ka | Joseph’s slogan: keep in English?
- `memberActions:levels.4.name` | Immediate hold | Agarang hold | hold kept in English
- `memberActions:appeals.uphold` | Uphold | Panatilihin | uphold
- `memberActions:appeals.overturn` | Overturn | Baligtarin | overturn
- `fiscal:ReviewCard.confirmed` | Confirmed: holds the copyright, charitable use of funds, accepts the fee terms. | Kinumpirma: hawak ang copyright, para sa kawanggawa ang paggamit ng pondo, tinatanggap ang mga tuntunin sa bayarin. | charitable purpose: legal
- `chapters:Meetup.when` | {{week}} {{weekday}} of the month, {{time}} | {{week}} {{weekday}} ng buwan, {{time}} | weekday of the month
- `admin:modules.teen_jurisdiction_rules.description` | Teen membership, module 04: one rule per country or US state, filled in by a lawyer, saying whether teens may join from there, the minimum age, and until what age a guardian must agree. The code decides no law: a place w | Teen membership, module 04: isang patakaran bawat bansa o estado ng US, na pinunan ng abogado, na nagsasabi kung puwedeng sumali ang mga teen mula roon, ang pinakamababang edad, at hanggang anong edad kailangang sumang-a | teen and guardian kept in English
- `admin:Onboarding.mail.name.1` | Welcome home | Welcome sa bago mong tahanan | email name
- `admin:Onboarding.mail.name.4` | How to earn your year | Paano makukuha ang isang taon mo | email name, ambiguous
- `emails and push: layout.newMembers` | Please welcome our *newest family* | Salubungin ang *mga bago nating kapamilya* | Kapamilya is also a TV network’s tag
- `emails and push: mail.memberAction.reasons.sexual_misconduct` | Sexual misconduct | Sekswal na maling asal | policy wording

## Counts to check

These English phrases drop the number for exactly 1 ("Once", "You skipped one step"). In Tagalog the same form is used for 2, 3, 5, 7, 8, 10 ..., so it needs {{count}} (2 steps must not read as one). Run
`node scripts/check-i18n.mjs --warnings` for the ones that still leave the number out:
`admin:Onboarding.invitedOn`, `admin:Onboarding.mail.opens`, `admin:Onboarding.mail.times`,
`admin:InvitationCard.timeline.opens`, `admin:InvitationCard.insights.lastOf`, `onboarding:Finished.skipped`.
