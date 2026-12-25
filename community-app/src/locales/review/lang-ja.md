# Japanese (日本語): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Japanese ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Japanese | why it is unsure.

- `profiles:Pronouns.theyThem` | they/them | they/them（性別を示さない） | pronoun options
- `auditions:Review.callback` | Callback | 二次審査 | callback: 二次審査 or コールバック
- `auditions:Details.sides` | Sides for {{role}} | {{role}}の抜粋台本 | sides: no single standard term
- `studioProjects:Details.pay.sweat_equity` | Sweat equity | スウェットエクイティ | sweat equity loanword
- `badges:names.fellow_starter` | Usher | 案内係 | badge names (2961 to 2969)
- `profiles:BannerV2.chooseFeatured` | Choose featured badge | 代表バッジを選ぶ | featured badge
- `collab:Labels.roleKind.featured` | Featured | 端役 | featured role: may sound too small
- `insight:Sentiment.positive` | Works | 良い | feedback label Works
- `insight:Sentiment.concern` | Concern | 気になる | feedback label Concern
- `memberActions:levels.4.name` | Immediate hold | 即時保留 | immediate hold: rule wording
- `memberActions:levels.1.name` | Reminder | お願い | reminder: may be too soft for a moderation step
- `builder:Card.reward.free_declined` | {{level}}: {{count}} months of {{path}}, not approved | {{level}}：{{path}} {{count}} か月分、承認されませんでした | decline of free months, different word on purpose
- `fiscal:FiscalPage.apply` | Apply for sponsorship | スポンサーシップを申請 | fiscal sponsorship "apply" differs from jobs on purpose
- `live:Stage.replay` | Replay | 録画 | replay: 録画 or アーカイブ
- `chapters:wallTitle` | Chapter wall | 支部のウォール | chapter wall
- `emails and push: layout.digestHeading` | Hi {{n}}, we saved you a *seat* | {{n}} さん、*お席*をご用意しました | warm wording, not literal
- `emails and push: mail.guideFooter` | This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide. | このメールは人ではなく、Collective の AI コミュニティガイドが書いたものです。設定 › コミュニティガイド で「ガイドからのメールを受け取る」がオンになっているためお送りしています。 | names a setting

Added on Dec 25 2026, with the words that came in from the Pilot, Near Me and Member levels work:

- `admin:LevelsEditor.confirm` | From {{old}} to {{next}} a month, for new sign ups only. Members who already pay keep the price they joined at, also when it renews. | 月額 {{old}} から {{next}} に変わります。新規登録だけが対象です。すでに支払っているメンバーは、更新時も加入時の料金のままです。 | a promise to members who already pay: check that it says their price stays, also when it renews
- `admin:LevelsEditor.unlocksField` | Unlocks list, one line each | 「使えるもの」のリスト（1行に1つ） | the name of the “Unlocks” list
- `badges:names.beta_builder` | Pilot Builder | パイロットビルダー | “Pilot” replaced “Beta” (PILOT-001): a trial phase, not an aeroplane pilot
- `admin:modules.beta_points.label` | Pilot points (2027 rules) | パイロットポイント（2027年ルール） | “Pilot points”, the same word
- `studioDiscover:Near.title` | Near Me | 近く | “Near Me”, a menu item and a page title
- `studioDiscover:Near.openToWork` | Open to work | 仕事を受付中 | the heading over people who say they are open to work
- `studioDiscover:Near.nothingYet` | Nothing near you yet: {{list}}. | 近くにまだないもの：{{list}}。 | the list holds things like events and gigs; does the sentence read well before it
- `emails: sig.withKindness` | With Kindness, | 思いやりを込めて | the sign-off over Joseph Eulo’s signature in every email
