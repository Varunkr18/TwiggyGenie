import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { DemoButton } from "@/components/DemoButton";
import { FoodPhoto } from "@/components/FoodPhoto";
import { AppIcon, type AppIconName } from "@/components/AppIcon";
import { Mascot } from "@/components/Mascot";
import { PublicHeader } from "@/components/PublicHeader";
import { RestaurantCard } from "@/components/RestaurantCard";
import { CUISINES, cuisinePhoto } from "@/lib/food-images";
import { DEMO_PROFILE, type Profile } from "@/lib/profile";
import { callApi } from "@/lib/server/api";
import { loadPublicRestaurants } from "@/lib/server/public-catalog";
import { sessionToken } from "@/lib/server/session";

const LIVE_MCP_URL = "https://twiggy-api.vercel.app/mcp";
const POPULAR = 8;

/** Real counts from the dataset (docs/PLAN.md section 5): 120 restaurants, 3,000 dishes, 6 cities. */
const STATS = [
  { icon: "store" as AppIconName, title: "120+", body: "Restaurants" },
  { icon: "sparkle" as AppIconName, title: "3,000+", body: "Dishes" },
  { icon: "pin" as AppIconName, title: "6 cities", body: "Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune" },
  { icon: "chat" as AppIconName, title: "AI assistant", body: "Order in plain words, English or Hinglish" },
  { icon: "shield" as AppIconName, title: "Diet & allergy safe", body: "Veg, Jain, eggetarian and allergen checks on the server" },
];

export default async function Home() {
  const token = await sessionToken();
  // Signed in: popular places in the user's own city. Otherwise the demo city.
  const me = token ? await callApi<{ profile: Profile }>("/api/me", { token }) : null;
  const city = me?.ok ? me.body.profile.city : DEMO_PROFILE.city;
  const restaurants = await loadPublicRestaurants(city);
  const popular = restaurants?.filter((r) => r.is_open).slice(0, POPULAR) ?? [];

  return (
    <VStack gap={0} hAlign="stretch">
      <PublicHeader isSignedIn={Boolean(token)} />
      <VStack as="main" gap={10} hAlign="stretch" className="twiggy-page">
        {/* Hero: words and actions on the left, a real dish photo and Genie on the right. */}
        <HStack as="section" gap={8} vAlign="center" wrap="wrap" padding={8} className="twiggy-hero" aria-label="Genie">
          <StackItem style={{ flex: "1 1 26rem", minWidth: 0 }}>
            <VStack gap={5} hAlign="start">
              <Token color="orange" icon={<AppIcon name="sparkle" size="xsm" />} label="AI-powered food ordering" />
              <Heading level={1} type="display-2">
                Order food anywhere,{" "}
                <Text type="inherit" color="accent">
                  with AI.
                </Text>
              </Heading>
              <Text type="large" color="secondary">
                Meet Genie, your personal food assistant. Find, customise and order from 120+ restaurants across 6
                cities, right from a chat. Your diet, allergies and budget are checked on every dish.
              </Text>
              <HStack gap={3} wrap="wrap" vAlign="start">
                <Button href="/chat" label="Chat with Genie" variant="primary" size="lg" />
                <Button href="/restaurants" label="Browse restaurants" variant="secondary" size="lg" />
                <DemoButton variant="ghost" />
              </HStack>
              <Text type="supporting" color="secondary">
                The demo opens a fresh guest account: vegetarian, peanut allergy, Bengaluru, ₹500 budget.
              </Text>
            </VStack>
          </StackItem>
          <StackItem style={{ flex: "1 1 22rem", minWidth: 0 }}>
            <HStack gap={0} vAlign="end" hAlign="center">
              <StackItem style={{ flex: "1 1 auto", maxWidth: "34rem" }}>
                <FoodPhoto
                  src="/home/hero.webp"
                  alt="A North Indian spread: dal, paneer curry, chole, naan and raita"
                  ratio={5 / 3}
                  sizes="(max-width: 767px) 100vw, 45vw"
                  radius="container"
                  isPriority
                />
              </StackItem>
              <StackItem style={{ marginInlineStart: "calc(-1 * var(--spacing-12))", flexShrink: 0 }}>
                <Mascot size={150} />
              </StackItem>
            </HStack>
          </StackItem>
        </HStack>

        <VStack as="section" gap={0} hAlign="stretch" aria-label="Twiggy in numbers">
          <Grid columns={{ minWidth: 190, repeat: "fit" }} gap={3}>
          {STATS.map((s) => (
            <Card key={s.title} padding={4} width="100%">
              <HStack gap={3} vAlign="start">
                <AppIcon name={s.icon} size="lg" color="accent" />
                <VStack gap={0.5}>
                  <Text weight="bold" size="lg">
                    {s.title}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {s.body}
                  </Text>
                </VStack>
              </HStack>
            </Card>
          ))}
          </Grid>
        </VStack>

        <VStack as="section" gap={4} hAlign="stretch" aria-label="Cuisines">
          <Heading level={2}>What are you craving today?</Heading>
          <Grid columns={{ minWidth: 112, repeat: "fit" }} gap={4}>
            {CUISINES.map((c) => (
              <ClickableCard key={c} href={`/restaurants?cuisine=${encodeURIComponent(c)}`} label={c} variant="transparent" padding={1} width="100%">
                <VStack gap={2} hAlign="center">
                  <StackItem style={{ width: "min(100%, 6.5rem)" }}>
                    <FoodPhoto src={cuisinePhoto(c)} alt="" ratio={1} sizes="104px" radius="full" />
                  </StackItem>
                  <Text weight="semibold">
                    {c}
                  </Text>
                </VStack>
              </ClickableCard>
            ))}
          </Grid>
        </VStack>

        <VStack as="section" gap={4} hAlign="stretch" aria-label="Popular near you">
          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
            <VStack gap={0.5}>
              <Heading level={2}>Popular near you</Heading>
              <Text color="secondary">
                Top-rated open restaurants in {city}. ETAs are from the city centre; yours follow your address.
              </Text>
            </VStack>
            <Link href="/restaurants">View all restaurants</Link>
          </HStack>
          {popular.length ? (
            <Grid columns={{ minWidth: 280, repeat: "fit" }} gap={4}>
              {popular.map((r, i) => (
                <RestaurantCard key={r.restaurant_id} r={r} isPriority={i < 4} />
              ))}
            </Grid>
          ) : (
            <Text color="secondary">Restaurants could not be loaded right now. Try again in a moment.</Text>
          )}
        </VStack>

        <VStack as="section" gap={0} hAlign="stretch" aria-label="For AI assistants">
        <Card padding={6} width="100%">
          <HStack gap={6} wrap="wrap" vAlign="center">
            <StackItem style={{ flex: "1 1 22rem", minWidth: 0 }}>
              <VStack gap={2} hAlign="start">
                <Heading level={2}>For AI assistants: connect to our MCP server</Heading>
                <Text color="secondary">
                  Claude, Cursor or MCP Inspector get the same eight tools and the same safety rules as Genie. Get a
                  token with POST /api/eval/token, then send it as a Bearer token.
                </Text>
              </VStack>
            </StackItem>
            <StackItem style={{ flex: "1 1 22rem", minWidth: 0 }}>
              <CodeBlock code={LIVE_MCP_URL} title="Streamable HTTP endpoint" width="100%" isWrapped />
            </StackItem>
          </HStack>
        </Card>
        </VStack>
      </VStack>
    </VStack>
  );
}
