import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { DemoButton } from "@/components/DemoButton";
import { SiteHeader } from "@/components/SiteHeader";
import { sessionToken } from "@/lib/server/session";

const LIVE_MCP_URL = "https://twiggy-api.vercel.app/mcp";

const RULES = [
  {
    title: "Your diet and allergies, enforced",
    body: "The server refuses a dish that breaks your profile, whoever asks.",
  },
  {
    title: "Nothing is ordered without your yes",
    body: "Genie shows the total, the ETA and your address, then waits.",
  },
  {
    title: "Over budget? It asks twice",
    body: "Above your budget or ₹2000, you confirm the amount again.",
  },
];

const page = { width: "100%", maxWidth: 1080, marginInline: "auto" } as const;

export default async function Home() {
  const isSignedIn = Boolean(await sessionToken());
  return (
    <VStack gap={0}>
      <SiteHeader isSignedIn={isSignedIn} />
      <VStack as="main" gap={10} padding={6} style={page}>
        <VStack as="section" gap={4} hAlign="start" aria-label="Genie">
          <Heading level={1} type="display-2">
            Order dinner by just saying it.
          </Heading>
          <Text type="large" color="secondary">
            Genie finds safe dishes, builds your cart, and waits for your yes.
          </Text>
          <HStack gap={3} vAlign="start" wrap="wrap">
            <DemoButton />
            <Button
              href="/signup"
              label="Sign up"
              variant="secondary"
              size="lg"
            />
            <Button href="/login" label="Log in" variant="ghost" size="lg" />
          </HStack>
          <Text type="supporting">
            The demo opens a fresh guest account: vegetarian, peanut allergy,
            Bengaluru, ₹500 budget.
          </Text>
        </VStack>

        <Divider />

        <VStack as="section" gap={0} aria-label="What Genie respects">
          <Grid columns={{ minWidth: 260 }} gap={6}>
            {RULES.map((r) => (
              <VStack key={r.title} gap={2}>
                <Heading level={2}>{r.title}</Heading>
                <Text color="secondary">{r.body}</Text>
              </VStack>
            ))}
          </Grid>
        </VStack>

        <Divider />

        <VStack
          as="section"
          gap={3}
          hAlign="start"
          aria-label="For AI assistants"
        >
          <Heading level={2}>
            For AI assistants: connect to our MCP server
          </Heading>
          <Text color="secondary">
            Claude, Cursor or MCP Inspector get the same eight tools and the
            same safety rules.
          </Text>
          <CodeBlock
            code={LIVE_MCP_URL}
            title="Streamable HTTP endpoint"
            width="100%"
            isWrapped
          />
        </VStack>
      </VStack>
    </VStack>
  );
}
