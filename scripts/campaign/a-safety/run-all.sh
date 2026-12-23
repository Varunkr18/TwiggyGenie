#!/bin/sh
# Runs the whole Area A matrix sequentially (<=8 concurrent calls). Usage: sh scripts/campaign/a-safety/run-all.sh [menu-full-budget-min]
cd "$(dirname "$0")/../../.."
B=${1:-9}
pnpm exec tsx scripts/campaign/a-safety/cart.ts
pnpm exec tsx scripts/campaign/a-safety/search.ts
pnpm exec tsx scripts/campaign/a-safety/menu.ts --part sample
pnpm exec tsx scripts/campaign/a-safety/menu.ts --part full --budget-min $B
pnpm exec tsx scripts/campaign/a-safety/merge.ts
