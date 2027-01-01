# Thai (ไทย): needs a native speaker

Translated by Claude on Dec 23 2026 (LANG-015), not by a native speaker. Thai ships switched off: have it read through before
a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Strings to check

One line each: `namespace:key` | English | Thai | why it is unsure.

- `admin:Onboarding.agreedV2Words` | Their box: “I’m 18 or older, and I’ve read and agree to the Terms of Service, Privacy Policy and The Collective Kindness Code.” | ข้อความในช่องที่ติ๊ก: “ฉันอายุ 18 ปีขึ้นไป และได้อ่านและยอมรับข้อกำหนดในการให้บริการ นโยบายความเป็นส่วนตัว และหลักปฏิบัติแห่งน้ำใจของ Collective แล้ว” | quotes the public website’s consent box
- `admin:Onboarding.mail.name.4` | How to earn your year | วิธีรับสมาชิกภาพหนึ่งปีของคุณ | "your year" of what?
- `emails and push: extra.someone` | Someone | สมาชิกคนหนึ่ง | phrase chosen to fit every position
- `emails and push: mail.trial.ends` | Your free {{tier}} trial ends on {{when}}. After that, the card you added is charged the {{tier}} price each month, and nothing changes for you. | ช่วงทดลองใช้ {{tier}} ฟรีของคุณจะสิ้นสุดใน {{when}} หลังจากนั้นเราจะเรียกเก็บค่า {{tier}} ทุกเดือนจากบัตรที่คุณเพิ่มไว้ และคุณยังใช้งานได้เหมือนเดิมทุกอย่าง | check with a Latin level name
- `emails and push: layout.comingUp` | Coming *up* | อีเวนต์*เร็วๆ นี้* | "events" added for the gold word
- `emails and push: mail.guideFooter` | This email was written by the Collective’s AI community guide, not a person. You’re getting it because “Let the guide email me” is on in Settings, Community guide. | อีเมลนี้เขียนโดยไกด์คอมมูนิตี้ของ Collective ซึ่งเป็น AI ไม่ใช่คน คุณได้รับเพราะเปิด “ให้ไกด์ส่งอีเมลหาฉัน” ไว้ในการตั้งค่า ส่วนไกด์คอมมูนิตี้ | names a setting

## Site words to settle first

Used all over the site, so a better word here changes many strings. From the glossary the translation followed.

| English | Thai | Note |
|---|---|---|
| Room | ห้อง | Rooms too |
| Space | สเปซ | loanword; the older name of a Room; Space Admin = แอดมินสเปซ |
| Chapter | สาขา |  |
| Crew (a member-run film crew) | ทีมถ่ายทำ | indie crews = ทีมถ่ายทำอินดี้ |
| Crew Lead | หัวหน้าทีมถ่ายทำ | Co-lead = หัวหน้าทีมร่วม |
| Kindness Code | หลักปฏิบัติแห่งน้ำใจ |  |
| Code of Conduct | หลักปฏิบัติ |  |
| Moderator | ผู้ดูแล |  |
| Super Admin | ซูเปอร์แอดมิน |  |
| Going | จะไป |  |
| Handle | ชื่อผู้ใช้ | the @name |
| Headline | คำโปรย |  |
| Connection | คอนเนกชัน |  |
| Casting call | ประกาศแคสติ้ง |  |
| Self-tape | เซลฟ์เทป |  |

Added on Dec 25 2026, with the words that came in from the Pilot, Near Me and Member levels work:

- `admin:LevelsEditor.confirm` | From {{old}} to {{next}} a month, for new sign ups only. Members who already pay keep the price they joined at, also when it renews. | จาก {{old}} เป็น {{next}} ต่อเดือน สำหรับผู้สมัครใหม่เท่านั้น สมาชิกที่จ่ายอยู่แล้วยังใช้ราคาตอนที่เข้าร่วม รวมถึงตอนต่ออายุด้วย | a promise to members who already pay: check that it says their price stays, also when it renews
- `admin:LevelsEditor.unlocksField` | Unlocks list, one line each | รายการ “ปลดล็อก” บรรทัดละหนึ่งอย่าง | the name of the “Unlocks” list
- `badges:names.beta_builder` | Pilot Builder | Pilot Builder | “Pilot” replaced “Beta” (PILOT-001): a trial phase, not an aeroplane pilot
- `admin:modules.beta_points.label` | Pilot points (2027 rules) | คะแนนนำร่อง (กติกาปี 2027) | “Pilot points”, the same word
- `studioDiscover:Near.title` | Near Me | ใกล้ฉัน | “Near Me”, a menu item and a page title
- `studioDiscover:Near.openToWork` | Open to work | พร้อมรับงาน | the heading over people who say they are open to work
- `studioDiscover:Near.nothingYet` | Nothing near you yet: {{list}}. | ใกล้คุณยังไม่มี: {{list}} | the list holds things like events and gigs; does the sentence read well before it
- `emails: sig.withKindness` | With Kindness, | ด้วยน้ำใจ | the sign-off over Joseph Eulo’s signature in every email
