# Chapter subdomains

Each live chapter's site is this same app at `https://<slug>.theindiefilmcollective.org` (`src/core/chapters/site.ts`).

## How the data service accepts them

The data service and the media Worker accept a chapter's site without listing it in `ALLOWED_ORIGINS` or `APP_ORIGINS`. The helper is `cloudflare/data/src/origins.js`. It covers:

- credentialed CORS;
- sign-in hand-offs (`redirect_to`);
- the "I'm human" check's host name;
- presence;
- `GET /origins/allowed`, which the media Worker asks and then caches for a minute.

## Which origins are allowed

- **Allowed:** `https://<slug>.<base>` while a chapter with that slug exists and isn't archived. Closed chapters count, because their editors use them.
  - `<base>` is the community site's domain (`APP_ORIGIN` `https://community.<base>`), or `CHAPTER_SITE_DOMAIN` when that is set.
  - Dev and rehearsal have no `community.` origin, so they accept no chapter sites.
- **Refused:**
  - archived and unknown chapters;
  - a second label (`a.b.<base>`);
  - lookalikes (`<slug>.<base>.evil.com`);
  - `http`, a port, a path, or credentials in the address.
- **Caching:** answers are kept for a minute on each Worker isolate. A rename or archive clears them on the isolate that made the change.

## Signing in

The session is a bearer token kept in each site's own browser storage. A member therefore signs in once on each chapter site. Email code, Google, Facebook and Apple all work there, and each one comes back to the chapter site.

**Turnstile:** the widget's allowed hostnames must include the chapter subdomains. A widget set to the parent domain covers them.

## Editing

The **Super Admin** can always edit a chapter, whether or not they are a member of it. The chapter's **coordinators** can edit it while Chapters is on. Everyone else gets 403.

- **Description:** "Edit", on the chapter page and in Admin › Chapters.
- **Cover (banner):** has focus and zoom.
- **Picture (avatar):** has focus and zoom. It was added in migration `0040_chapter_picture.sql`.

## New or renamed chapters

The subdomain itself must be connected in Cloudflare: a Pages custom domain on `ifc-community-prod` plus a proxied CNAME. The data service has no Cloudflare API token for Pages, so it can't do this itself.

Admin › Chapters shows "Subdomain connected" or "Subdomain not connected yet" for each chapter. The browser asks the address directly, so this works only on the real domain.

A site that answers with Cloudflare's own error page also reads as "connected". The check proves that DNS and the certificate work, not that the Pages domain is attached.
