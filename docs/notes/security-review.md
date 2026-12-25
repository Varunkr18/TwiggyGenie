# Security review notes

Each entry covers what we found, the risk and the fix. Newest first.

## 2026-12-25 · /api/genie/turns accepted a user token alone

- **Found:** while planning M11 evals. `apps/api/src/routes/genie.ts` only ran `requireUser`.
  `INTERNAL_API_KEY` was never passed to `genieRouter` (`create-app.ts`). The web app sent the key on turn calls
  only when it was forwarding a visitor IP.
- **Risk:** anyone with a user token could reserve turns directly. The public `POST /api/eval/token` hands out a
  token to anyone. That let a caller:
  1. Fill the shared daily cap (`GENIE_DAILY_TURN_CAP`, 60), which locks every real user out of Genie for the rest
     of the IST day.
  2. Write made-up usage (tokens, cost) on their own turns.

  No OpenAI credit was at risk, because the model runs in the web app, not the API.
- **Fix:**
  - `requireInternalKey` runs before `requireUser` on POST and PATCH `/api/genie/turns`. It compares the
    `X-Twiggy-Internal-Key` header in constant time (`safeEqual`). A missing, wrong or different-length key gets
    401 `UNAUTHORIZED` with a next-step message. With `INTERNAL_API_KEY` unset, every call is refused.
  - The web app always sends the key on both turn calls (`isInternal: true`). If the API refuses the key, the web
    app shows the "can't reach Twiggy" notice, not "session ended".
  - Eval guests (`guest_kind = 'eval'`) have their own daily pool (`EVAL_DAILY_TURN_CAP`, default 400), so eval
    runs and public chat never block each other.
- **Tests:** `apps/api/src/routes/genie.test.ts`:
  - no key, wrong key, key of a different length, empty key, right key;
  - right key without a user token (still 401);
  - key not configured;
  - the two pools are separate, including under parallel reservations.
- **Residual:** the key is a shared secret held by the web server and the eval runner (`EVAL_INTERNAL_API_KEY`,
  local `.env` only). If it leaks, rotate `INTERNAL_API_KEY` on both Vercel projects.
