"use client";

import { Button } from "@astryxdesign/core/Button";
import { clearHistory } from "@/lib/chat-history";

/** Log out (POST, so a link cannot log you out). Clears this tab's chat history first. */
export function LogoutForm() {
  return (
    <form action="/api/session/logout" method="post" onSubmit={clearHistory}>
      <Button type="submit" label="Log out" variant="secondary" size="sm" />
    </form>
  );
}
