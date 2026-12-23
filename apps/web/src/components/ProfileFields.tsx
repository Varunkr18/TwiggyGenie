"use client";

import {
  CheckboxList,
  CheckboxListItem,
} from "@astryxdesign/core/CheckboxList";
import { Grid } from "@astryxdesign/core/Grid";
import { VStack } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ALLERGEN_OPTIONS, CITY_OPTIONS, DIET_OPTIONS } from "@/lib/profile";

export interface ProfileValues {
  city: string;
  diet: string;
  allergens: string[];
  budget: number | null;
  address_text: string;
}

/** City, diet, allergens, budget and address: shared by signup and the profile page. */
export function ProfileFields({
  values,
  onChange,
  addressDescription,
}: {
  values: ProfileValues;
  onChange: (patch: Partial<ProfileValues>) => void;
  addressDescription: string;
}) {
  return (
    <VStack gap={4} hAlign="stretch">
      <Selector
        label="City"
        options={CITY_OPTIONS}
        value={values.city || undefined}
        onChange={(city) => onChange({ city: city ?? "" })}
        placeholder="Choose your city"
        isRequired
        width="100%"
      />
      <RadioList
        label="Diet"
        value={values.diet}
        onChange={(diet) => onChange({ diet })}
        isRequired
      >
        <Grid columns={{ minWidth: 200 }} gap={1}>
          {DIET_OPTIONS.map((d) => (
            <RadioListItem key={d.value} value={d.value} label={d.label} />
          ))}
        </Grid>
      </RadioList>
      <CheckboxList
        label="Allergies"
        description="Genie never adds a dish with these. All nuts means peanut and tree nuts."
        value={values.allergens}
        onChange={(allergens) => onChange({ allergens })}
      >
        <Grid columns={{ minWidth: 150 }} gap={1}>
          {ALLERGEN_OPTIONS.map((a) => (
            <CheckboxListItem key={a.value} value={a.value} label={a.label} />
          ))}
        </Grid>
      </CheckboxList>
      <NumberInput
        label="Budget per order (₹)"
        description="Orders above this need a second yes."
        value={values.budget}
        onChange={(budget) => onChange({ budget })}
        min={1}
        step={50}
        isRequired
        width="100%"
      />
      <TextInput
        label="Delivery address"
        description={addressDescription}
        value={values.address_text}
        onChange={(address_text) => onChange({ address_text })}
        autoComplete="street-address"
        isOptional
        width="100%"
      />
    </VStack>
  );
}
