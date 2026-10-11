# Repository Guidelines

## Project Structure & Module Organization

The Bun entry point is `src/index.ts`. HTTP and WebSocket endpoints live in `src/router/`; shared integrations and business logic belong in `src/utils/`; shared TypeScript declarations are in `src/types.ts`. Eta views are under `src/templates/`, with admin views in `src/templates/admin/`. Static files are served from `public/`. Operational utilities live in `scripts/` and `cold/`, while provider IP lists are stored in `ranges/`. Runtime video data belongs in `videos/` and should not be committed.

## Build, Test, and Development Commands

- `bun install` installs dependencies from `bun.lockb`.
- `bun run dev` starts `src/index.ts` in watch mode on the configured local environment.
- `bun run src/index.ts` runs the service once, matching the Docker command.
- `bunx tsc --noEmit` performs the required strict TypeScript check.
- `docker build -t preservetube-backend .` builds the production container image.

The current `bun test` package script is a failing placeholder, not a test suite. Do not present it as validation.

## Coding Style & Naming Conventions

Use TypeScript ES modules, two-space indentation, and single quotes. Follow existing naming: camelCase for functions and variables, PascalCase for types, and descriptive kebab-case filenames such as `rate-limit.ts`. Use the `@/` alias for imports rooted at `src/`. Keep handlers small and move reusable behavior into `src/utils/`. Avoid unnecessary intermediate variables, classes, aggressive type assertions, and redundant generics. Do not add defensive checks for trusted deployment configuration or expected local dependencies.

## Testing Guidelines

No automated test framework or coverage threshold is currently configured. For changes, always run `bunx tsc --noEmit`; ask the maintainer before running tests. If adding tests, place them near the relevant module as `*.test.ts`, add a working package script, and document any external services or fixtures required.

## Commit & Pull Request Guidelines

Write concise, lowercase imperative commits. Prefer `fix(<area>): <specific change>` for bugs, for example `fix(glacier): resolve object key extension`; use `<area>: <specific change>` for other work. Pull requests should explain the behavior change, identify affected routes or jobs, link related issues, list validation performed, and include screenshots for Eta template changes.

## Security & Configuration

Configuration includes credentials for PostgreSQL, Redis, S3-compatible storage, mail, and external APIs. Never commit `.env`, `keys.yaml`, `s3.json`, downloaded videos, or production-derived data. Document new environment variables in the pull request and keep secrets out of logs and fixtures.
