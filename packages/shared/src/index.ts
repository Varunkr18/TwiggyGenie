import { z } from "zod";

/** Diets a profile can have (docs/PLAN.md sections 6-8). */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const dietSchema = z.enum(DIETS);
export type Diet = z.infer<typeof dietSchema>;

export * from "./dataset.js";
