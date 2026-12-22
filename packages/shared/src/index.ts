import { z } from "zod";

/** Diets a profile can have (docs/PLAN.md sections 6-8). */
export const dietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type Diet = z.infer<typeof dietSchema>;
