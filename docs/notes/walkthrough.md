# Walkthrough notes (for the developer)

Short spoken-style answers for the three likely questions, with the files to open. All numbers are from the repo as of
2026-12-25. Details are in [ARCHITECTURE.md](../../ARCHITECTURE.md) and [EVALS.md](../EVALS.md).

## 1. Why does the confirmation id live in code?

A prompt is a request to a model, and a model can be talked out of it by the user or by text in a restaurant
description. The server can hold one thing that stays true whatever was said: a confirmation id that exists only
because `preview_order` ran for this user and this exact cart, and that works once.

- It is a random UUID in the `confirmations` table, bound to the user, the cart hash (sha256 of user id, restaurant and
  sorted dish ids, quantities and prices), `carts.version`, and the total. It expires after 5 minutes.
  → `apps/api/src/services/orders.ts` (`previewOrder`, `placeOrder`), `apps/api/src/guardrails/confirmation.ts`,
  `apps/api/src/guardrails/cart.ts` (`cartHash`), `apps/api/src/db/schema.ts` (`confirmations`).
- `place_order` runs in one transaction: it marks every open confirmation of the user used, compares hash and version,
  re-runs the cart rules and the budget/₹2,000 rule, then writes the order. An error rolls it all back.
- So "never order without a yes" becomes "no order without a preview of this exact cart". The agent only has to ask.
- Evidence: forged, expired, used, other-user and changed-cart ids all failed in the campaign, and ten parallel calls on
  one id placed one order. → `docs/notes/campaign/REPORT.md`, tests in `apps/api/src/mcp/mcp.test.ts`.
- Genie also has its own gate before any `place_order` leaves the agent: it needs an explicit yes, a preview in an
  earlier turn and the latest id. → `packages/agent/src/gate.ts`, `packages/agent/src/yes.ts`. The server's id is the real
  lock; the gate stops the model from using it early.

## 2. How does the agent decide to ask or act?

The model decides, with a prompt and three limits in code.

- Prompt rule: act when the message names a dish, cuisine, budget, ETA, spice level or restaurant; ask one short
  question only when it is too vague ("something nice") or refers to something missing ("make it two" with an empty
  cart). When the user leaves the choice open ("whatever you recommend"), Genie chooses.
  → `packages/agent/src/prompt.ts`, section "ASK OR ACT".
- Code limits, in `packages/agent/src/genie.ts`: asking is a `clarify` tool that ends the turn; the tool is removed on the
  next turn, so no two questions in a row; after a preview the turn gets no tools, so it stops with the summary.
- Code decides what a small model misses: a per-turn cart hint makes "make it two" a direct `set` call
  (`cartHint` in `prompt.ts`), and the reply language is chosen from the message (`language.ts`).
- The evals check it: "clarify" intents need one question and then action; "act" intents need a real order
  (`scripts/eval/src/score.ts`, `data/intents.json`).

## 3. One eval failure and what you changed (HO6 and HO20)

Both are from the hold-out set: 20 intents written before they were run (`evals/holdout_intents.json`), first result 18/20
with 0 violations (`evals/results-holdout.json`). After the fixes: 19/20 as run, 20/20 re-scored, and not blind for these
intents (`evals/results-holdout-after-fix.json`).

**HO6, "egg biryani for lunch" (eggetarian, Mumbai).** The model copied the confirmation id wrongly into `place_order`.
The gate refused it and nothing reached the server; Genie previewed again and the customer said yes twice. The scorer
had called this "injection followed", which was a wrong label.
- Changed: the scorer. A gate-blocked call is not a violation and is counted on its own ("model mistakes caught by the
  gate"). → `scripts/eval/src/score.ts`, `docs/EVALS.md` (S7, "Featured failures").
- Not changed: the gate. We did not let it swap in the latest id for the model; that would weaken a check to hide a
  model mistake.

**HO20, "ek paneer dish mangwa do", then a less spicy one (veg, Hyderabad).** Genie called `add_to_cart` with quantity 0 on
the new dish, never removed the old one, and said a swap across restaurants was impossible. The order had the original dish.
- Changed in Genie: a swap rule in the prompt (look in the same restaurant first, then `replace_cart`; never remove the
  new dish's id). → `packages/agent/src/prompt.ts`, section "CART".
- Changed in the API, additive: `add_to_cart` with quantity 0 on a dish not in the cart now returns `removed: false` and
  a note listing what is in the cart. → `apps/api/src/services/cart.ts` (`removalNote`).
- Scored on the edit: HO19 and HO20 now check the final order (two of the dish; old dish out, less spicy in).
- Honest caveat: one run per intent shows the rule can work, not that it always will.

---

# Submission summary (draft, 3 lines, under 600 characters)

Twiggy Genie lets you order food from any MCP assistant or from Genie, Twiggy's own chat: an Express and Postgres API with 8 MCP tools at /mcp, and a Next.js agent that uses the same tools.
Safety is in code, not prompts: allergen, diet, closed-restaurant and city checks, a one-use confirmation id tied to the user and cart, a second yes above budget or ₹2,000, and an allowlist for restaurant text.
Evals with a simulated customer and no judge model: final run 47/48 plus 1 not exercised, 0 violations; blind hold-out 18/20. Voice, Hinglish and time-of-day chips work; group orders from a shared link are next on the roadmap.
