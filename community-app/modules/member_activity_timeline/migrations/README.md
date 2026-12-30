# Migrations

Name each file `NNNN_<what>.sql`, with NNNN from this module's block in `modules/MIGRATION-BLOCKS.md` (the block is also
`migrations.block` in `module.json`). Only create and change this module's own tables, and list each one in `tables`.
`pnpm gen:modules` copies the files into `cloudflare/data/migrations/`; `pnpm check:modules` fails the build when a file
is outside the block, reuses a number or touches another table.

Every migration must be safe to run before the switch is on and safe to run twice (`create table if not exists`).
