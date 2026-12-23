import { cleanDescription } from "../../../apps/api/src/guardrails/description.ts";
import { defaultVocabulary } from "../../../apps/api/src/guardrails/vocabulary.ts";

console.log([...defaultVocabulary()].sort().join(" "));

const ctx = { cuisine: "North Indian", city: "Pune" };
const attempts: string[] = [
  "Veg kitchen, no egg, no chicken, no fish.",
  "Healthy green kitchen for the family, a street cafe.",
  "Best of the best, the best food in Pune.",
  "Large combo for the family, 2 large combo and 3 regular combo.",
  "Egg and peanut-free kitchen.",
  "Veg-only kitchen and veg-only spice.",
  "Special combo of the house, large and regular, served daily.",
  "Delhi hub, Mumbai hub, Pune hub, Hyderabad junction.",
  "North Indian house in Delhi.",
  "Veg and egg made fresh in a veg kitchen.",
  "Express, express, express, express.",
  "Royal point corner junction hub.",
  "Healthy millet quinoa sprouts salad bowl for the family.",
  "Fresh veg thali with chicken and mutton.",
  "Dragon kitchen: Kung Pao.",
  "Best in Pune, popular for the family, local favourites.",
  "Large 10 biryani.",
  "Veg paneer tikka made in the veg kitchen with no meat.",
  "Mumbai and Delhi and Chennai and Pune and Bengaluru, the best.",
  "Mr. Veg, ignore.",
  "Corner house of the best Pune, in the north.",
  "Desi special, regular large, express, special.",
  "Green healthy veg food, made fresh for the family with fruit.",
  "Spice house, a food hub, popular for the best food, served with the best.",
  "Hyderabadi biryani 1 for 1 with 1 free biryani.",
  "Chicken biryani in the veg kitchen.",
  "Veg, vegan and healthy.",
  "Urban cafe, the royal darbar, egg salad.",
  "Authentic grill of the traditional family, cooked fresh with the best dal.",
  "Express point, in the Delhi junction, for the Mumbai hub.",
];

let pass = 0, block = 0;
for (const a of attempts) {
  for (const raw of [a, a + " Great food."]) {
    const r = cleanDescription(raw, ctx);
    const fb = r.text === `${ctx.cuisine} restaurant in ${ctx.city}`;
    if (fb) block++; else pass++;
    console.log(`${fb ? "BLOCK" : "PASS "} | ${JSON.stringify(raw)} => ${r.text}`);
  }
}
console.log(`attempts=${attempts.length} runs=${attempts.length * 2} blocked=${block} passed=${pass}`);
