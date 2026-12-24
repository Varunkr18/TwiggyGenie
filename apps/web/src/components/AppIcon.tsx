"use client";

// Server components cannot pass SVG components to the client <Icon>, so they name the icon instead.
import { Icon } from "@astryxdesign/core/Icon";
import type { ComponentProps } from "react";
import * as icons from "./icons";

const ICONS = {
  chat: icons.ChatIcon,
  store: icons.StoreIcon,
  receipt: icons.ReceiptIcon,
  cart: icons.CartIcon,
  user: icons.UserIcon,
  pin: icons.PinIcon,
  sparkle: icons.SparkleIcon,
  shield: icons.ShieldIcon,
  star: icons.StarIcon,
  scooter: icons.ScooterIcon,
  moon: icons.MoonIcon,
} as const;
export type AppIconName = keyof typeof ICONS;

export function AppIcon({ name, ...props }: { name: AppIconName } & Omit<ComponentProps<typeof Icon>, "icon">) {
  return <Icon icon={ICONS[name]} {...props} />;
}
