/**
 * Converts the raw images in data/images/ (gitignored, owner-supplied) into small WebP files for the web app.
 *
 *   node scripts/optimize-images.mjs
 *
 * Output (committed): apps/web/public/food/<dish-slug>.webp, apps/web/public/food/cuisine-<name>.webp,
 * apps/web/public/home/hero.webp. The raw names are opaque, so each one was identified by eye and mapped here.
 * Dish slugs follow data/images/"Twiggy Genie Menu & Dish Catalog.pdf".
 */
import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const SRC = join(ROOT, "data/images");
const FOOD = join(ROOT, "apps/web/public/food");
const HOME = join(ROOT, "apps/web/public/home");

/** Raw file id (watermarked_img_<id>.webp) → output slug. */
const MAP = [
  ["10168005061194532811", "dal-makhani"],
  ["10367355966735403132", "paneer-butter-masala"],
  ["10892879670945995686", "veg-manchurian"],
  ["11086030943504751930", "cuisine-chinese"],
  ["11104518538394839175", "sprouts-chaat"],
  ["11169017133823998435", "chilli-paneer"],
  ["11471577902962678105", "aloo-paratha"],
  ["11867182802221779962", "cuisine-desserts"],
  ["12391891720111832151", "quinoa-salad"],
  ["1251777189121425621", "dabeli"],
  ["12621298868122426187", "pani-puri"],
  ["13453916626054623130", "rava-upma"],
  ["13570791804955210232", "pav-bhaji"],
  ["14038647287756582825", "chicken-kathi-roll"],
  ["14416982587198042804", "hyderabadi-chicken-biryani"],
  ["14816922507371593662", "kung-pao-chicken"],
  ["15071719872330231981", "cuisine-north-indian"],
  ["15846570306464608415", "millet-khichdi"],
  ["1619875474709723954", "schezwan-fried-rice"],
  ["1625004033875490801", "cuisine-seafood"],
  ["16255362301229121213", "lemon-rice"],
  ["1684053127702916791", "grilled-chicken-bowl"],
  ["18157450487036207177", "cuisine-biryani"],
  ["18310096343649234979", "egg-biryani"],
  ["18433117347749322968", "butter-chicken"],
  ["2233187814620791604", "gulab-jamun"],
  ["2624790398421189511", "medu-vada"],
  ["3316135133064961681", "bhel-puri"],
  ["3542823573695009549", "veg-hakka-noodles"],
  ["401805936989494623", "fish-fry"],
  ["4959637216143735117", "veg-dum-biryani"],
  ["4977020640333625082", "veg-thali"],
  ["5612559867098303646", "idli-sambar"],
  ["6664471057912059000", "cuisine-street-food"],
  ["6688182811500706720", "crab-masala"],
  ["7227887167838765426", "chole-bhature"],
  ["7553627408144088237", "kadai-paneer"],
  ["757741159485472029", "rogan-josh"],
  ["7650357670813665609", "masala-dosa"],
  ["7872942839389445434", "paneer-biryani"],
  ["7916013644318032436", "chettinad-chicken"],
  ["7937329859175919242", "jeera-rice"],
  ["8236796231718243342", "cuisine-healthy"],
  ["8266183630803695680", "chocolate-brownie"],
  ["8435495984524574735", "peanut-chikki"],
  ["8556757163687655320", "paneer-tikka-salad"],
  ["8789744926450809407", "egg-fried-rice"],
  ["8976861961459735702", "prawn-curry"],
  ["9219916254951999225", "mutton-biryani"],
  ["9293112789811556191", "fruit-custard"],
  ["9474547391296276115", "cuisine-south-indian"],
  ["9659962918111678253", "vada-pav"],
  ["9767143384666613803", "rasmalai"],
];
/** Dishes that reuse another dish's photo (per the catalogue). */
const REUSE = [["mysore-masala-dosa", "masala-dosa"]];
/** The hero is a wide crop of this slug's source. */
const HERO_SLUG = "cuisine-north-indian";

const FOOD_MAX = 900;
const HERO_MAX = 1920;

async function main() {
  await mkdir(FOOD, { recursive: true });
  await mkdir(HOME, { recursive: true });
  const present = new Set(await readdir(SRC));
  let total = 0;
  for (const [id, slug] of MAP) {
    const file = `watermarked_img_${id}.webp`;
    if (!present.has(file)) throw new Error(`missing source ${file} for ${slug}`);
    const out = join(FOOD, `${slug}.webp`);
    await sharp(join(SRC, file))
      .resize({ width: FOOD_MAX, height: FOOD_MAX, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 62, effort: 6, smartSubsample: true })
      .toFile(out);
    total += (await stat(out)).size;
    if (slug === HERO_SLUG) {
      const hero = join(HOME, "hero.webp");
      // Sources are 1024 px: crop wide, never upscale.
      const { width = HERO_MAX } = await sharp(join(SRC, file)).metadata();
      const w = Math.min(width, HERO_MAX);
      await sharp(join(SRC, file))
        .resize({ width: w, height: Math.round(w * 0.6), fit: "cover" })
        .webp({ quality: 74, effort: 6 })
        .toFile(hero);
      total += (await stat(hero)).size;
    }
  }
  for (const [slug, from] of REUSE) await copyFile(join(FOOD, `${from}.webp`), join(FOOD, `${slug}.webp`));
  const credits = join(SRC, "CREDITS.md");
  if (present.has("CREDITS.md")) await copyFile(credits, join(FOOD, "CREDITS.md"));
  console.log(`${MAP.length + REUSE.length} food images + hero, ${Math.round(total / 1024)} KB`);
}

await main();
