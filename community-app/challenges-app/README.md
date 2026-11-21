# IFC Challenges app (front end)

React + Vite front end for challenges.theindiefilmcollective.org. The API is the Worker in `../cloudflare/challenges`.

- `npm install`, then `npm test` (13 tests, including full flows through the real Worker rules on sample data).
- Build the site: `CHALLENGES_WORKER_DIR=../cloudflare/challenges CHALLENGES_SEED_DIR=./seed npm run build`
- Build the one-file preview: same variables, `npm run build:preview && node build-artifact.mjs`.
- `seed/sample.sql` is SAMPLE data for the preview only. Never run it on a real database.

Every feature beyond the pages is a module with a switch, off by default in the database. See the module list in the organizer page.
