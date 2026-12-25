# Secret scan

**Date:** 2026-12-25 · **Scope:** every tracked file at HEAD, and all 69 commits reachable from any ref
(`git rev-list --all`). Untracked files and `.env` were not scanned (see "Not covered").

## Method

All with `git grep` (tree and every revision):

1. Provider key shapes: OpenAI (`sk-`, `sk-proj-`), Neon (`npg_`), GitHub (`ghp_`, `github_pat_`), Slack (`xox`),
   AWS (`AKIA`), Google (`AIza`), Vercel (`vcp_`), PEM private keys.
2. Connection strings: `postgres://` and `postgresql://` with user and password.
3. Literal assignments to names ending in `SECRET`, `API_KEY`, `TOKEN` or `PASSWORD` with a value of 24+ characters.
4. JWT-shaped strings (`eyJ….….`), because the eval results and campaign files handle tokens.
5. Whether `.env` was ever committed (`git log --all -- .env`), and which env files are tracked.

## Findings

| Check | Result |
|---|---|
| `.env` in history | Never committed. Only `.env.example` is tracked (names, no values). |
| Provider key shapes, tree and history | None. |
| JWT-shaped strings, tree and history | None (so `evals/results-*.json` and the campaign files hold no tokens). |
| Connection strings | Only test fixtures: `postgres://postgres:postgres@localhost:5432/twiggy_test` (CI service container, `.github/workflows/ci.yml`) and fake `u:p` / `u:secret` Neon-shaped URLs in `apps/api/src/db/connection.test.ts` and `targets.test.ts`. No real host or password. |
| Literal secrets | Only two test-only values: `ci-test-only-jwt-secret-not-real-0123456789` (CI) and `test-only-jwt-secret-0123456789abcdef` (`apps/api/src/test/app.ts`). Both are labelled, and neither is the production secret. The e2e internal key in `apps/web/playwright.config.ts` is likewise test-only. |
| Vercel ids | `docs/notes/vercel-deploy.md` and `docs/HANDOFF.md` hold project, team and deployment ids (`prj_`, `team_`, `dpl_`). They are identifiers, not credentials: they cannot be used without a Vercel login. |

**No real secret was found in the tree or in history.**

## Intentional: the public demo password

`README.md` now states the demo password (`Genie-Demo-7bcfc937`) next to the three test logins. This is on purpose, by the
developer's decision: it is public, for demo accounts with fake data only. It appears in no other tracked file and in
no earlier commit.

Where the code uses `DEMO_PASSWORD`, checked by search:

- `apps/api/src/db/seed-demo.ts` and `cli.ts` (`db:seed-demo`): sets the password of the three seeded accounts
  `demo-veg@twiggy.app`, `demo-jain@twiggy.app` and `demo-nonveg@twiggy.app`, and nothing else.
- `apps/web/e2e/smoke.spec.ts` and `m10.spec.ts`: log in as those accounts (the tests skip when it is not set).

No other code path reads it. It is not used for `JWT_SECRET`, `INTERNAL_API_KEY`, the database or any signup. The demo
accounts can chat and order but cannot edit their profile (`FORBIDDEN` in `apps/api/src/routes/me.ts`).

**What this scan cannot confirm:** that the same string is not reused as a password somewhere outside this repo
(Vercel env, your `.env`, other sites). It was not compared with those, because `.env` is off limits to the agent.
Please check that yourself, and rotate by changing `DEMO_PASSWORD` and re-running `db:seed-demo` (it resets the three
passwords) and the README line.

## Not covered

- `.env` and Vercel's environment variables (the real `DATABASE_URL`, `JWT_SECRET`, `INTERNAL_API_KEY`,
  `OPENAI_API_KEY`). The scan checked that their shapes are absent from git, not their values. To check values
  yourself, search the repo history for each value from your own shell, without printing it, for example:
  `git rev-list --all | xargs -n 20 git grep -c -F -f <(printf '%s\n' "$VALUE")`.
- Files ignored by git (`.env`, `.vercel/`, `.next*`, `data/images/`, `test-results/`): they do not reach GitHub.
  `.vercelignore` keeps `.env*` out of Vercel uploads.
- GitHub's own secret scanning and any history outside this clone.
