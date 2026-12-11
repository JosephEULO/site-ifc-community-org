# Review: core group (namespace core: English worded by shared code in src/core)

Strings I was unsure of. Format: namespace.key | English | translation (es / fr / pt) | why.

- core.Tiers.*.name | "Filmmaker", "Talent", "Studio", "Emerging Storyteller" | kept in English everywhere | lead decision: plan names; only "Community Member" is translated (Miembro de la comunidad / Membre de la communauté / Membro da comunidade).
- core.Labels.audience.filmmakers | Filmmaker tier and up | Nivel Filmmaker en adelante / Niveau Filmmaker et plus / Nível Filmmaker em diante | follows the plan-name decision; collab.json still says "nivel Cineasta" etc. (collab group), so the two should be lined up.
- core.Tiers.perMonth | {{amount}}/mo | {{amount}}/mes / {{amount}}/mois / {{amount}}/mês | amount comes from fmtMoney, so es shows "9,99 US$/mes".
- core.Labels.stage.* | Assembly, Rough cut, Picture lock... | es Primer armado / Primer corte / Corte final de imagen; fr Ours / Premier montage / Montage image verrouillé; pt Primeira montagem / Primeiro corte / Imagem travada | post-production stage names vary by country; please check with an editor.
- core.Labels.insight.cinematography | Cinematography | Dirección de fotografía / Image / Fotografia | fr "Image" is the usual critique word; "Direction de la photographie" is the alternative.
- core.Labels.company.sales_agent | Sales agent | Agente de ventas / Vendeur international / Agente de vendas | fr industry term for film sales agents.
- core.Labels.sentiment.concern | Concern | Preocupa / À revoir / Preocupa | short pill labels next to "Works"/"Mixed".
- core.Skills.items.* | skill suggestions (Shot listing, Blocking, Focus pulling, Set dressing, ADR...) | see files | trade jargon; several kept as the English trade word (Steadicam, Gimbal, Foley, Self-tape, Motion graphics); software names never translated. Members save the suggestion in the language they pick it in.
- core.Skills.items.scriptEditing | Script editing | Edición de guion / Script doctoring / Revisão de roteiro | fr uses the common anglicism.
- core.Collab.roles.* | Role {{n}}: ... | Papel / Rôle / Papel {{n}} | "role" here is an acting part in a casting call.
- core.Guide.range | {{what}} must be a whole number from {{lo}} to {{hi}}. | "{{what}}: tiene que ser..." (same pattern fr/pt) | colon form avoids gender agreement with the field name.
- core.DemoAccounts.*.description | "{{name}}, approved for Indie Film Lab." etc. | worded without gendered adjectives (con acceso aprobado / accès approuvé / acesso aprovado) | names don't tell us gender.
- core.Operations.draftHelpText | the Support helper's starting help text | full translations | it's admin-editable content; "Start from draft" now inserts it in the admin's language. Menu names inside it (Configuración, Membresía, Gestionar facturación, Denunciar, Reportar un error) copied from the settings/billing/support files; check they still match.
- core.Billing.percentOff | {{n}}% off | {{n}} % de descuento / {{n}} % de réduction / {{n}}% de desconto | es/fr spacing before % per style; pt without.
- core.Fiscal.budget / Guide.spendLimit | dollar limits written in text | 10.000.000 US$ / 10 000 000 $ / US$ 10.000.000 | written out by hand in each language's format.
