# Arabic (العربية): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Arabic ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Arabic | why it is unsure.

- `outreach:OutreachSettings.callsHint` | When someone calls you and the app is closed: “Ana is calling you”. | عندما يتصل بك أحدهم والتطبيق مغلق: «Ana يتصل بك». | masculine verb for any caller
- `admin:modules.messenger_call_push.description` | Sends a phone or browser notification ("X is calling you") when a member is called and doesn't have the app open, and "Missed call from X" if nobody answers. Only to members who turned on phone and browser notifications, | يرسل إشعارًا إلى الهاتف أو المتصفح («X يتصل بك») عند الاتصال بعضو لم يكن التطبيق مفتوحًا لديه، و«مكالمة فائتة من X» إن لم يرد أحد. فقط إلى الأعضاء الذين شغّلوا إشعارات الهاتف والمتصفح، ويمكنهم إيقاف إشعارات المكالمات في  | masculine verb for any caller
- `emails and push: call.ring` | {{who}} is calling you | {{who}} يتصل بك | masculine verb for any caller
- `emails and push: mail.memberAction.appealLink` | If you think this is a mistake, you can appeal within {{days}} days here: {{url}}. A person on our team will review it, and it won't be the person who made this decision. | إذا كنت ترى أن هذا خطأ، يمكنك الاعتراض خلال مهلة محددة (بالأيام: {{days}}) من هنا: {{url}}. سيراجع الاعتراض شخص من فريقنا، ولن يكون هو من اتخذ هذا القرار. | stiff, so any number fits
- `emails and push: mail.hibernation.soon` | You haven’t used the community in a while. In {{days}} days, on {{when}}, your account will be hibernated: hidden from the directory, search and profile pages. Nothing is deleted. | لم تستخدم المجتمع منذ مدة. سيوضع حسابك في السبات في {{when}} (الأيام المتبقية: {{days}})، أي سيُخفى من دليل الأعضاء والبحث وصفحات الملفات الشخصية. لن يُحذف شيء. | stiff, so any number fits
- `emails and push: layout.newMembers` | Please welcome our *newest family* | لنرحّب معًا *بأحدث أفراد العائلة* | gold words start with an attached preposition
- `emails and push: layout.comingUp` | Coming *up* | الفعاليات *القادمة* | "events" added for the gold word
- `emails and push: mail.guideFooter` | This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide. | كتب هذه الرسالة مرشد المجتمع في Collective، وهو ذكاء اصطناعي وليس شخصًا. تصلك لأن خيار «السماح للمرشد بمراسلتي بالبريد الإلكتروني» مفعّل في الإعدادات، مرشد المجتمع. | names a setting

## Site words to settle first

Used all over the site, so a better word here changes many strings. From the glossary the translation followed.

| English | Arabic | Note |
|---|---|---|
| Room | غرفة (ج. غرف) |  |
| Space | مساحة (ج. مساحات) |  |
| Chapter | فرع (ج. فروع) |  |
| Crew | طاقم (ج. طواقم) | member-run film crew |
| Crew Lead | قائد الطاقم |  |
| Kindness Code | ميثاق اللطف |  |
| Code of Conduct | مدونة السلوك |  |
| Moderator | مشرف (ج. مشرفون) |  |
| Super Admin | المسؤول الأعلى | pl. المسؤولون الأعلون → use "فريق المسؤول الأعلى" or "كل مسؤول أعلى" |
| Going | سأحضر | list/count: الحضور |
| Handle | المعرّف |  |
| Headline | العنوان التعريفي |  |
| Connection | جهة تواصل (ج. جهات تواصل) |  |
| Casting call | دعوة لتجارب الأداء |  |
| Self-tape | تجربة أداء مصوّرة ذاتيًا |  |

Added on Dec 25 2026, with the words that came in from the Pilot, Near Me and Member levels work:

- `admin:LevelsEditor.confirm` | From {{old}} to {{next}} a month, for new sign ups only. Members who already pay keep the price they joined at, also when it renews. | من {{old}} إلى {{next}} شهريًا، للاشتراكات الجديدة فقط. يحتفظ الأعضاء الذين يدفعون بالفعل بالسعر الذي انضموا به، وعند التجديد أيضًا. | a promise to members who already pay: check that it says their price stays, also when it renews
- `admin:LevelsEditor.unlocksField` | Unlocks list, one line each | قائمة «يفتح»، عنصر واحد في كل سطر | the name of the “Unlocks” list
- `badges:names.beta_builder` | Pilot Builder | Pilot Builder | “Pilot” replaced “Beta” (PILOT-001): a trial phase, not an aeroplane pilot
- `admin:modules.beta_points.label` | Pilot points (2027 rules) | نقاط Pilot (قواعد 2027) | “Pilot points”, the same word
- `studioDiscover:Near.title` | Near Me | بالقرب مني | “Near Me”, a menu item and a page title
- `studioDiscover:Near.openToWork` | Open to work | متاحون للعمل | the heading over people who say they are open to work
- `studioDiscover:Near.nothingYet` | Nothing near you yet: {{list}}. | لا شيء قريب منك بعد من: {{list}}. | the list holds things like events and gigs; does the sentence read well before it
- `emails: sig.withKindness` | With Kindness, | مع خالص اللطف، | the sign-off over Joseph Eulo’s signature in every email
