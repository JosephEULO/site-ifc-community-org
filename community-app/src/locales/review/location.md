# Review: location group (namespaces location, onboarding)

Strings I was unsure of. Format: key · English · es / fr / pt · why.

- French tone (whole `location` namespace and `onboarding.BasicsStep.locationNotSaved`) · — · uses "vous" · the brief asked for "tu", but every French file on the site (including `onboarding`, where the picker appears) uses "vous", as does the README. Switch both namespaces together if the site moves to "tu".
- location.LocationDialog.titleOwn, location.LocationPrompt.body, location.LocationPicker.label · "Where are you based?" / "Where you’re based" · ¿Dónde vives? / Où habitez-vous ? / Onde você mora? · "based" (where you work from) said as "where you live" so French needs no basé/basée agreement. A native speaker may prefer "¿Desde dónde trabajas?" or similar.
- location.LocationPicker.hint · "…like “Newark, NJ”…" · «Guadalajara, Jalisco» / « Lyon, France » / “Campinas, São Paulo” · local examples instead of Newark. Each one works with the search (narrowing by region name or country name). Brazilian state codes like "SP" don't narrow the search, so the full state name is used.
- location.LocationPicker.notListed (and the texts that quote it) · "My town isn’t listed" · Mi ciudad no aparece / Ma ville n’est pas dans la liste / Minha cidade não está na lista · "town" became "city" in all three (more natural); the quotes elsewhere repeat it exactly.
- location.LocationPicker.city · "City or town" · Ciudad o pueblo / Ville ou commune / Cidade · pt has no common short pair; "Cidade" alone covers towns in Brazilian usage.
- location.LocationPicker.region / WhereMembersAre.noRegion · "State or region" · Estado o región / État ou région / Estado ou região · French "État" fits the US, Brazil, Mexico; "province" is not mentioned.
- location.LocationPicker.credit · "City list from GeoNames, under CC BY 4.0." · licence credit, keep both links; fr uses "sous licence".
- location.WhereMembersAre.summary · "{{members}} in {{countries}}. Demo and AI accounts aren’t counted." · pt "não entram na conta" · idiomatic "aren't counted"; "não são contadas" is the literal alternative.
- location.LocationDialog.descriptionOther · "…noted in the Audit log…" · Registro de actividad / Journal d’audit / Registro de auditoria · uses the Audit Log section names already in admin.json.
- Country names (countries.ts) · e.g. "United States" · from Intl.DisplayNames in the language on screen (Estados Unidos / États-Unis / Estados Unidos) · browser-provided, so wording can vary slightly between browsers. The saved profile line ("City, Country" when there's no region) keeps the English country name, because it is stored text that every viewer sees. City and region names are never translated.
