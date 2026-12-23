"use client";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Layout";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ProfileFields, type ProfileValues } from "@/components/ProfileFields";
import type { Profile } from "@/lib/profile";

function toValues(p: Profile): ProfileValues {
  return {
    city: p.city,
    diet: p.diet,
    allergens: p.allergens,
    budget: p.budget,
    address_text: p.address_text,
  };
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Sends only the fields that changed (PUT /api/me/profile is a partial update). */
export function ProfileForm({ initial }: { initial: Profile }) {
  const router = useRouter();
  const [saved, setSaved] = useState(toValues(initial));
  const [values, setValues] = useState(saved);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const patch: Record<string, unknown> = {};
  if (values.city !== saved.city) patch.city = values.city;
  if (values.diet !== saved.diet) patch.diet = values.diet;
  if (!sameList(values.allergens, saved.allergens))
    patch.allergens = values.allergens;
  if (values.budget !== saved.budget && values.budget !== null)
    patch.budget = values.budget;
  if (values.address_text.trim() !== saved.address_text)
    patch.address_text = values.address_text.trim();
  const hasChanges = Object.keys(patch).length > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!hasChanges) return;
    setIsLoading(true);
    setStatus(null);
    try {
      const res = await fetch("/api/session/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => null)) as
        (Profile & { message?: string }) | null;
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok || !data) {
        setStatus({
          type: "error",
          text: data?.message ?? "Could not save. Try again.",
        });
        return;
      }
      const next = toValues(data);
      setSaved(next);
      setValues(next);
      setStatus({
        type: "success",
        text: "Profile saved. Genie uses it from your next message.",
      });
    } catch {
      setStatus({
        type: "error",
        text: "Could not reach Genie. Check your connection and try again.",
      });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <VStack gap={4} hAlign="stretch">
        {status && <Banner status={status.type} title={status.text} />}
        <ProfileFields
          values={values}
          onChange={(p) => setValues((v) => ({ ...v, ...p }))}
          addressDescription="Orders are delivered here. Changing the city resets it to the city centre unless you type one."
        />
        <Button
          type="submit"
          label="Save changes"
          variant="primary"
          size="lg"
          isLoading={isLoading}
          isDisabled={!hasChanges}
        />
      </VStack>
    </form>
  );
}
