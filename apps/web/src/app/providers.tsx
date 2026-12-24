"use client";

import { LinkProvider } from "@astryxdesign/core/Link";
import { Theme } from "@astryxdesign/core/theme";
import type { ReactNode } from "react";
import { AppLink } from "@/components/AppLink";
import { defaultThemeSlug, themeModes, themes } from "../astryx-themes";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={themeModes[defaultThemeSlug] ?? "system"}>
      <LinkProvider component={AppLink}>{children}</LinkProvider>
    </Theme>
  );
}
