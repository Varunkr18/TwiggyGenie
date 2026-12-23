"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { type FormEvent, useState } from "react";
import { useSessionAction } from "@/components/useSessionAction";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { run, error, isLoading } = useSessionAction(
    "/api/session/login",
    "/chat",
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    void run({ email, password });
  }

  return (
    <form onSubmit={submit} noValidate>
      <VStack gap={4} hAlign="stretch">
        {error && <Banner status="error" title={error} />}
        <TextInput
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          isRequired
          size="lg"
          hasAutoFocus
        />
        <TextInput
          label="Password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          isRequired
          size="lg"
        />
        <Button
          type="submit"
          label="Log in"
          variant="primary"
          size="lg"
          isLoading={isLoading}
        />
        <Text size="sm" color="secondary">
          New here? <Link href="/signup">Create an account</Link>
        </Text>
      </VStack>
    </form>
  );
}
