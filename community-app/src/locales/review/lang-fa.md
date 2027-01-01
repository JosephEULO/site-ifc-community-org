# Persian (فارسی): needs a native speaker

Translated by Claude on Dec 31 2026 (LANG-016), not by a native speaker. Persian (Farsi) ships switched off: have it read
through before a Super Admin turns it on in Admin, Modules. Tone and plural forms: `../README.md`.

## Settle these first

- **Dates and numbers.** Months are the Gregorian ones and figures are 0 to 9 («31 دسامبر 2026»), as the rest of the site and
  its Arabic have them. A reader in Iran may expect the Solar Hijri calendar and the figures ۰ to ۹. `src/locales/fa/_meta.json`
  (`intl`) and `NEW_LOCALES` in `cloudflare/data/src/words/index.js` decide it, together.
- **The week.** The events calendar starts on Sunday in every language. A week in Iran starts on Saturday.
- **Which Persian.** The standard written Persian of Iran, everyday rather than formal, with «شما». Readers in Afghanistan and
  Tajikistan use other words for some things (and Tajik another alphabet).
- **Lists a member types.** The site separates a list (skills, gear, roles, festivals, topics) at the Latin comma (,), while a
  Persian keyboard types «،». The same is true of Arabic. Worth a small change to the site before either is turned on.

## Strings to check

One line each: `namespace:key` | English | Persian | why it is unsure.

- `conduct:Card.dont.pressure` | Pressure anyone into intimate or unsafe work. | فشار آوردن به کسی برای کار همراه با صمیمیت جسمی یا کار ناایمن. | “intimate or unsafe work”: the wording for intimate scenes should be plain and respectful
- `conduct:Steps.dont.pressure` | Pressure anyone into unsafe or intimate work. | فشار آوردن به کسی برای کار ناایمن یا کار همراه با صمیمیت جسمی. | “intimate or unsafe work”: the wording for intimate scenes should be plain and respectful
- `taxonomy:groups.above-the-line.label` | Above-the-Line | عوامل اصلی | above and below the line, a budget term with no fixed Persian wording
- `taxonomy:groups.below-the-line.label` | Below-the-Line | عوامل فنی و هنری | above and below the line, a budget term with no fixed Persian wording
- `taxonomy:roles.line-producer` | Line Producer | مدیر اجرایی تولید | producer titles: check against how Iranian credits name them
- `taxonomy:roles.executive-producer` | Executive Producer | تهیه‌کنندهٔ اجرایی | producer titles: check against how Iranian credits name them
- `notifications:Text.mentionPost` | {{who}} tagged you in a post | {{who}} شما را در یک پست نشان کرد | “tag” is said نشان, the same word as a badge
- `notifications:NotificationsPage.emptyBody` | When someone tags you, comments on your post or reacts to it, you’ll see it here. | وقتی کسی شما را نشان کند، برای پستتان نظر بنویسد یا به آن واکنش نشان دهد، اینجا می‌بینید. | “tag” is said نشان, the same word as a badge
- `feed:PostMenu.untag` | Remove my tag | برداشتن نشان من | “tag” is said نشان, the same word as a badge
- `core:Labels.sentiment.positive` | Works | جواب می‌دهد | “Works” and “Concern” as short labels for feedback
- `core:Labels.sentiment.concern` | Concern | نکتهٔ قابل بهبود | “Works” and “Concern” as short labels for feedback
- `core:Labels.sentiment.mixed` | Mixed | بینابین | “Works” and “Concern” as short labels for feedback
- `insight:Sentiment.positive` | Works | جواب داده | “Works” and “Concern” as short labels for feedback
- `insight:Sentiment.concern` | Concern | نکتهٔ قابل بهبود | “Works” and “Concern” as short labels for feedback
- `core:Labels.stage.assembly` | Assembly | چینش اولیه | editing terms (pacing, cut, sound): check against what Iranian editors say
- `core:Labels.stage.roughCut` | Rough cut | راف‌کات | editing terms (pacing, cut, sound): check against what Iranian editors say
- `projects:Stages.picturelock` | Picture lock | پیکچر لاک | editing terms (pacing, cut, sound): check against what Iranian editors say
- `insight:FilmStage.Picture lock` | Picture lock | پیکچر لاک | editing terms (pacing, cut, sound): check against what Iranian editors say
- `insight:FilmStage.Assembly` | Assembly | چینش اولیه | editing terms (pacing, cut, sound): check against what Iranian editors say
- `community:EventRsvp.goingButton` | Going | می‌آیم | «شما می‌آیید» for “Going”: does it read as a status
- `community:EventRsvp.youreGoing` | You’re going | شما می‌آیید | «شما می‌آیید» for “Going”: does it read as a status
- `studioDiscover:Sections.going` | You’re going | شما می‌آیید | «شما می‌آیید» for “Going”: does it read as a status
- `studioEvents:Register.going` | You’re going | شما می‌آیید | «شما می‌آیید» for “Going”: does it read as a status
- `spaces:SpacePage.tabs.Jobs` | Casting & Jobs | انتخاب بازیگر و کار | Casting & Jobs as a menu item
- `spaces:RoomFeatures.jobs.pickHeading` | Casting & Jobs: departments | انتخاب بازیگر و کار: دپارتمان‌ها | Casting & Jobs as a menu item
- `profiles:Pronouns.sheHer` | she/her | او (she/her) | pronouns: Persian has one word (او) for he, she and they, so the choices are explained
- `profiles:Pronouns.heHim` | he/him | او (he/him) | pronouns: Persian has one word (او) for he, she and they, so the choices are explained
- `profiles:Pronouns.theyThem` | they/them | او (they/them) | pronouns: Persian has one word (او) for he, she and they, so the choices are explained
- `badges:names.joined_crew` | Crew Member | یکی از عوامل | badge wording
- `badges:names.fellow_starter` | Usher | راهنمای سالن | badge wording
- `collab:Labels.roleKind.featured` | Featured | نقش مکمل شاخص | a featured role in a cast
- `studioOpportunities:labels.roleKind.featured` | Featured | نقش مکمل شاخص | a featured role in a cast
- `collab:FilmDetails.laurelsHint` | They show as laurels on your film’s page. | در صفحهٔ فیلم شما به شکل نشان جشنواره (برگ نخل) دیده می‌شوند. | festival laurels
- `admin:modules.screening_film_details.description` | On the Screening Room’s Submit a film form, and when editing a Screening Room film, members can add optional details: a poster image, a synopsis (up to 4,000 characters), genre and format from dropdowns, year, credits for director, writer and DoP (linked to… | اعضا در فرم ارسال فیلم سالن نمایش، و هنگام ویرایش فیلمی در آن، می‌توانند جزئیات اختیاری اضافه کنند: تصویر پوستر، خلاصهٔ داستان (تا 4,000 نویسه)، ژانر و قالب از فهرست کشویی، سال، نام کارگردان، نویسنده و مدیر فیلم‌برداری (اگر عضو جامعه باشند با لینک به پروفای… | festival laurels
- `admin:modules.luminary_badge.description` | The top badge, Luminary: a gold festival laurel around a star, earned the first time a member’s SparkScore reaches 100 and kept even if the score dips later. It shows in Your badges (in grey, with how to earn it, until then) and on a member’s profile once t… | بالاترین نشان، Luminary: برگ‌های نخل طلایی جشنواره دور یک ستاره، که اولین بار که SparkScore عضو به 100 برسد به او داده می‌شود و حتی اگر بعداً امتیاز پایین بیاید می‌ماند. در «نشان‌های شما» دیده می‌شود (تا آن موقع خاکستری، با توضیح راه گرفتنش) و وقتی عضو آن ر… | festival laurels
- `studio:terms.hybrid` | Hybrid | حضوری و آنلاین | hybrid (in person and online)
- `auditions:Review.callback` | Callback | تست دوم | callback, a second audition
- `auditions:Mine.callback` | You have a callback {{when}}. | شما به تست دوم دعوت شده‌اید: {{when}}. | callback, a second audition
- `auditions:Apply.slated` | I slated my name and the role at the start of my tape | در ابتدای ویدیوی تست، نام خودم و نقش را اعلام کرده‌ام | slate, saying your name at the start of a self-tape
- `auditions:Review.confirmed` | Slated and confirmed 18+ | نام و نقش را اعلام کرده و 18+ را تأیید کرده است | slate, saying your name at the start of a self-tape
- `auditions:Comp.profit` | Profit share | سهم از سود | kinds of pay: legal and money wording, so check the exact sense
- `auditions:Comp.equity` | Ownership equity | سهم مالکیت | kinds of pay: legal and money wording, so check the exact sense
- `auditions:Comp.exchange` | Work exchange | تبادل کار | kinds of pay: legal and money wording, so check the exact sense
- `auditions:Comp.investment` | Investment return | بازده سرمایه‌گذاری | kinds of pay: legal and money wording, so check the exact sense
- `auditions:Details.fairPlay` | Fair-play card | کارت انصاف | the fair-play card
- `crews:gear.signOut` | Sign out | تحویل گرفتن | gear going out and coming back
- `crews:gear.signIn` | Sign in | پس دادن | gear going out and coming back
- `reportCard:Page.intro` | Members rate the distributors, festivals, sales agents and aggregators they’ve worked with. Only members can read it. | اعضا به پخش‌کننده‌ها، جشنواره‌ها، نمایندگان فروش و تجمیع‌کننده‌هایی (aggregator) که با آن‌ها کار کرده‌اند نمره می‌دهند. فقط اعضا می‌توانند آن را بخوانند. | film aggregator
- `reportCard:AddCompany.description` | Add a distributor, festival, sales agent or aggregator you’ve worked with, then write your review. If it’s already listed, you’ll go straight to it. | پخش‌کننده، جشنواره، نمایندهٔ فروش یا تجمیع‌کننده‌ای (aggregator) را که با آن کار کرده‌اید اضافه کنید و بعد ارزیابی خود را بنویسید. اگر از قبل در فهرست باشد، مستقیم به صفحه‌اش می‌روید. | film aggregator
- `chapters:Access.keptOutBy` | kept out by {{name}}, {{date}} | کنار گذاشته‌شده از طرف {{name}}، {{date}} | keeping somebody out of a place on the site
- `chapters:Access.liftLabel` | Stop keeping {{name}} out | پایان دادن به کنار گذاشتن {{name}} | keeping somebody out of a place on the site
- `chapters:Access.keepOut` | Keep out | کنار گذاشتن | keeping somebody out of a place on the site
- `chapters:Leadership.callProducer` | This chapter is looking for a {{title}} — step in? | این شعبه به دنبال یک {{title}} است — شما پا پیش می‌گذارید؟ | a member stepping in to lead a chapter
- `chapters:Leadership.stepIn` | Step in | پا پیش می‌گذارم | a member stepping in to lead a chapter
- `memberActions:done.level4` | {{name}} is on hold pending review. | حساب {{name}} تا پایان بررسی موقتاً متوقف است. | putting something on hold
- `memberActions:appeals.uphold` | Uphold | تأیید تصمیم | an appeal: uphold or overturn
- `memberActions:appeals.overturn` | Overturn | لغو تصمیم | an appeal: uphold or overturn
- `admin:modules.project_details.description` | Create a Project and Edit project also take an image (on project cards), a banner (across the top of the project’s page), a YouTube or Vimeo link (played on the page), a logline and synopsis, a timeline (shoot month and dates), pay type (paid, deferred or s… | «ساختن پروژه» و «ویرایش پروژه» این‌ها را هم می‌گیرند: یک تصویر (روی کارت‌های پروژه)، تصویر سربرگ (بالای صفحهٔ پروژه)، لینک YouTube یا Vimeo (که در خود صفحه پخش می‌شود)، لاگ‌لاین و خلاصهٔ داستان، زمان‌بندی (ماه و تاریخ‌های فیلم‌برداری)، نوع پرداخت (با دستمزد… | deferred pay
- `admin:modules.teen_jurisdiction_rules.description` | Teen membership, module 04: one rule per country or US state, filled in by a lawyer, saying whether teens may join from there, the minimum age, and until what age a guardian must agree. The code decides no law: a place with no rule, a rule not marked Review… | عضویت نوجوانان، ماژول 04: برای هر کشور یا ایالت آمریکا یک قانون که وکیل آن را پر می‌کند و می‌گوید آیا نوجوانان از آنجا می‌توانند بپیوندند، حداقل سن چقدر است و تا چه سنی سرپرست قانونی باید موافقت کند. کد هیچ حکم قانونی‌ای تعیین نمی‌کند: جایی که قانونی ندارد،… | the rules for members under 18: legal wording
- `admin:modules.teen_membership.description` | Teen (13-17) membership, the Filmmaker Incubator. The pilot stays 18+. This is the main switch and the one shared teen rule: no private messages between adults and teens, private teen profiles, no paid work or agreements, safe events only, no marketing. It … | عضویت نوجوانان (13 تا 17 سال)، یا همان Filmmaker Incubator. دورهٔ آزمایشی همچنان 18+ است. این کلید اصلی و تنها قاعدهٔ مشترک نوجوانان است: بدون پیام خصوصی میان بزرگسالان و نوجوانان، پروفایل خصوصی برای نوجوانان، بدون کار با دستمزد یا توافق‌نامه، فقط رویدادهای… | the rules for members under 18: legal wording
- `admin:AddRoleForm.namePlaceholder` | Armorer | مسئول سلاح صحنه | roles that involve weapons
- `admin:AddRoleForm.aliases` | Other names people search for (comma separated) | نام‌های دیگری که مردم جستجو می‌کنند (با ویرگول انگلیسی «,» جدا کنید) | a list the member types: the site separates it at the Latin comma (,), which a Persian keyboard types as «،»; the wording says which
- `admin:AddRoleForm.aliasesPlaceholder` | weapons master, prop weapons | اسلحه‌دار فیلم, سلاح‌های صحنه | a list the member types: the site separates it at the Latin comma (,), which a Persian keyboard types as «،»; the wording says which
- `admin:BillingSettings.intro` | When a payment fails, members keep their tier for the grace period while Stripe retries, then move to the free tier (nothing is deleted). Referral settings are placeholders until you decide. | وقتی پرداختی ناموفق باشد، اعضا در طول مهلت پرداخت سطح عضویت خود را نگه می‌دارند و Stripe دوباره تلاش می‌کند؛ پس از آن به سطح رایگان منتقل می‌شوند (چیزی حذف نمی‌شود). تنظیمات معرفی تا زمان تصمیم شما موقتی هستند. | grace period
- `admin:BillingSettings.grace` | Grace period (days) | مهلت پرداخت (روز) | grace period
- `modules/beta_admin:module.label` | Pilot desk | میز برنامهٔ آزمایشی | words of the pilot program (Pilot desk, Tester of the Phase, To test, release candidate)
- `modules/beta_admin:testers.name` | Name Tester of the Phase | انتخاب آزمایشگر مرحله | words of the pilot program (Pilot desk, Tester of the Phase, To test, release candidate)
- `modules/beta_hq:hq.toTest` | To test | برای آزمایش | words of the pilot program (Pilot desk, Tester of the Phase, To test, release candidate)
- `modules/beta_admin:phase.release_candidate` | Release candidate | نسخهٔ نامزد انتشار | words of the pilot program (Pilot desk, Tester of the Phase, To test, release candidate)
- `emails and push: notice.reachedOut` | {{who}} reached out to you | {{who}} سراغ شما آمد | «سراغ شما آمد» for “reached out to you”: warm, or odd
- `emails and push: notice.heading.reaction` | Your work *reached* someone | کار شما *به دل* کسی نشست | “reached someone” is said “sat on somebody’s heart”
- `emails and push: notice.footer` | You get this because someone reached out while you were away. These emails come every few hours at most, and you can stop them anytime. | این ایمیل برای شما آمده چون وقتی نبودید یک نفر سراغ شما آمده است. این ایمیل‌ها حداکثر هر چند ساعت یک بار می‌آیند و هر زمان بخواهید می‌توانید آن‌ها را متوقف کنید. | the reason a member gets the email
- `emails and push: sig.withKindness` | With Kindness, | با مهربانی، | the sign-off over Joseph Eulo’s signature in every email
- `emails and push: extra.nonprofit` | Incorporated nonprofit · Federal 501(c)(3) recognition pending | سازمان غیرانتفاعی ثبت‌شده · تأیید فدرال 501(c)(3) در انتظار | the legal status line: it must say exactly this, and that the federal recognition is still pending
- `emails and push: mail.memberAction.appealLink` | If you think this is a mistake, you can appeal within {{days}} days here: {{url}}. A person on our team will review it, and it won't be the person who made this decision. | اگر فکر می‌کنید اشتباهی رخ داده، می‌توانید تا {{days}} روز از اینجا اعتراض کنید: {{url}}. یکی از افراد تیم ما آن را بررسی می‌کند؛ کسی غیر از فردی که این تصمیم را گرفته است. | the right to appeal
- `emails and push: extra.aiTag` | (AI) | (هوش مصنوعی) | said after an AI guide’s name
- `emails and push: call.ring` | {{who}} is calling you | {{who}} در حال تماس با شماست | the notice for a call

## Site words to settle first

Used all over the site, so a better word here changes many strings. From the glossary the translation followed.

| English | Persian | Note |
|---|---|---|
| Room | اتاق (ج. اتاق‌ها) |  |
| Space | فضا (ج. فضاها) |  |
| Chapter | شعبه (ج. شعبه‌ها) | city or country branch |
| Crew | گروه (ج. گروه‌ها) | member-run film crew: «گروه فیلم‌سازی» where «گروه» alone is unclear |
| crew | عوامل | people working on a film: عوامل فیلم |
| Crew Lead | سرپرست گروه |  |
| Community | جامعه | "the community" = جامعهٔ ما / جامعه; never «اجتماع» |
| Member | عضو (ج. اعضا) |  |
| Kindness Code | منشور مهربانی |  |
| Code of Conduct | آیین‌نامهٔ رفتاری |  |
| Moderator | ناظر (ج. ناظران) |  |
| Super Admin | مدیر ارشد |  |
| Handle | شناسه |  |
| Headline | معرفی یک‌خطی |  |
| Connection | ارتباط (ج. ارتباط‌ها) |  |
| Casting call | فراخوان بازیگر |  |
| Self-tape | سلف‌تیپ | first mention in help text may add «ویدیوی تست بازیگری» |
| Going | می‌آیم | list/count: شرکت‌کننده |
| Feed | فید |  |
| Profile | پروفایل | your profile: پروفایل شما |
| Share | اشتراک‌گذاری |  |
| Badge | نشان (ج. نشان‌ها) |  |
| Pilot points | امتیاز آزمایشی | Pilot HQ = Pilot HQ (Latin) |
