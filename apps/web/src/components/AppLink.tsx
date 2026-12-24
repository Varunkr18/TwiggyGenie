"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { isProtectedPath } from "@/lib/navigation";

/**
 * The link every Astryx component renders (through LinkProvider): next/link, except that a protected page is
 * never prefetched, so a signed-out prefetch (the redirect to /login) can never be replayed after logging in.
 */
export function AppLink(props: ComponentProps<typeof NextLink>) {
  const href = typeof props.href === "string" ? props.href : (props.href.pathname ?? "");
  return <NextLink {...props} prefetch={isProtectedPath(href) ? false : props.prefetch} />;
}
