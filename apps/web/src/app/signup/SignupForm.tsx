"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { type FormEvent, useState } from "react";
import { ProfileFields, type ProfileValues } from "@/components/ProfileFields";
import { useSessionAction } from "@/components/useSessionAction";
import { DEFAULT_BUDGET } from "@/lib/profile";

export function SignupForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<ProfileValues>({
    city: "",
    diet: "veg",
    allergens: [],
    budget: DEFAULT_BUDGET,
    address_text: "",
  });
  const { run, error, isLoading } = useSessionAction(
    "/api/session/signup",
    "/chat",
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    void run({
      email,
      password,
      name,
      city: profile.city,
      diet: profile.diet,
      allergens: profile.allergens,
      budget: profile.budget ?? DEFAULT_BUDGET,
      address_text: profile.address_text,
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <VStack gap={4} hAlign="stretch">
        {error && <Banner status="error" title={error} />}
        <TextInput
          label="Name"
          value={name}
          onChange={setName}
          autoComplete="name"
          isRequired
          width="100%"
        />
        <TextInput
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          isRequired
          width="100%"
        />
        <TextInput
          label="Password"
          type="password"
          description="At least 8 characters."
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          isRequired
          width="100%"
        />
        <Divider />
        <ProfileFields
          values={profile}
          onChange={(patch) => setProfile((p) => ({ ...p, ...patch }))}
          addressDescription="Leave it empty to use your city centre. You can change it later."
        />
        <Button
          type="submit"
          label="Create account"
          variant="primary"
          size="lg"
          isLoading={isLoading}
        />
        <Text size="sm" color="secondary">
          Have an account? <Link href="/login">Log in</Link>
        </Text>
      </VStack>
    </form>
  );
}
