# Hindi (हिन्दी): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Hindi ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Hindi | why it is unsure.

- `badges:names.fellow_starter` | Usher | अशर | usher badge
- `badges:names.ten_comments` | Good Notes | काम के नोट्स | could read as "work notes"
- `studio:photos.casting-1` | A woman in silhouette by the sea at sunset | सूर्यास्त के समय समुद्र किनारे एक महिला की परछाईं जैसी आकृति | silhouette
- `auditions:Apply.slated` | I slated my name and the role at the start of my tape | मैंने अपने टेप की शुरुआत में स्लेट किया है: अपना नाम और भूमिका बताई है | slate
- `lab:ApplicationForm.questions.agreement.label` | I will treat fellow Lab members with respect and keep shared work and feedback inside the Lab. | मेरी सहमति है: Lab के साथी सदस्यों का सम्मान करना, और साझा किए गए काम और फ़ीडबैक को Lab के अंदर ही रखना। | a promise members agree to: must be firm
- `auditions:Comp.equity` | Ownership equity | मालिकाना हिस्सेदारी | pay term
- `auditions:Comp.exchange` | Work exchange | काम के बदले काम | pay term
- `spaces:SpacePage.rule2` | Only share footage, likeness and contact details you have permission to share. | सिर्फ़ वही फ़ुटेज, चेहरा या छवि और संपर्क जानकारी साझा करें जिसे साझा करने की आपको अनुमति है। | likeness: legal weight
- `crews:gear.signOut` | Sign out | गियर लें | gear out and back
- `insight:Sentiment.concern` | Concern | चिंता | Concern may sound heavy
- `memberActions:levels.4.name` | Immediate hold | तत्काल रोक | immediate hold, not a ban
- `memberActions:levels.5.name` | Removal | समुदाय से हटाना | removal
- `billing:MembershipSection.choosePlan` | Choose a path | अपनी राह चुनें | राह is slightly poetic
- `chapters:Leadership.stepIn` | Step in | ज़िम्मेदारी सँभालें | step in, loose
- `admin:BillingSettings.title` | Grace period and referrals | मोहलत की अवधि और रेफ़रल | grace period
- `emails and push: mail.guideFooter` | This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide. | यह ईमेल Collective के AI समुदाय गाइड ने लिखा है, किसी इंसान ने नहीं। आपको यह इसलिए मिला है क्योंकि “सेटिंग्स”, “समुदाय गाइड” में “गाइड मुझे ईमेल कर सके” चालू है। | names a setting

## Counts to check

These English phrases drop the number for exactly 1 ("Once", "You skipped one step"). In Hindi the same form is used for 0. The screens mostly show these only from 1 up, so this is a small thing. Run
`node scripts/check-i18n.mjs --warnings` for the ones that still leave the number out:
`admin:Onboarding.invitedOn`, `admin:Onboarding.mail.opens`, `admin:Onboarding.mail.times`,
`admin:InvitationCard.timeline.opens`, `admin:InvitationCard.insights.lastOf`, `onboarding:Finished.skipped`.

Added on Dec 25 2026, with the words that came in from the Pilot, Near Me and Member levels work:

- `admin:LevelsEditor.confirm` | From {{old}} to {{next}} a month, for new sign ups only. Members who already pay keep the price they joined at, also when it renews. | हर महीने {{old}} से {{next}}, सिर्फ़ नए साइन-अप के लिए। जो सदस्य पहले से भुगतान करते हैं, उनके लिए जुड़ते समय वाली कीमत ही रहती है, रिन्यू होने पर भी। | a promise to members who already pay: check that it says their price stays, also when it renews
- `admin:LevelsEditor.unlocksField` | Unlocks list, one line each | “इससे खुलता है” सूची, हर लाइन में एक चीज़ | the name of the “Unlocks” list
- `badges:names.beta_builder` | Pilot Builder | पायलट बिल्डर | “Pilot” replaced “Beta” (PILOT-001): a trial phase, not an aeroplane pilot
- `admin:modules.beta_points.label` | Pilot points (2027 rules) | पायलट पॉइंट (2027 के नियम) | “Pilot points”, the same word
- `studioDiscover:Near.title` | Near Me | मेरे आस-पास | “Near Me”, a menu item and a page title
- `studioDiscover:Near.openToWork` | Open to work | काम के लिए उपलब्ध | the heading over people who say they are open to work
- `studioDiscover:Near.nothingYet` | Nothing near you yet: {{list}}. | आपके आस-पास अभी ये नहीं हैं: {{list}}। | the list holds things like events and gigs; does the sentence read well before it
- `emails: sig.withKindness` | With Kindness, | दयालुता के साथ, | the sign-off over Joseph Eulo’s signature in every email
