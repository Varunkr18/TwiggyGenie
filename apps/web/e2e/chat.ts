// Shared chat helpers for the e2e specs.
//
// The Genie composer silently drops a message sent while a turn is still running (GenieChat.send returns early
// when busy) and clears the box anyway. A test that sends two messages in a row, or clicks Add and then types,
// must wait for the first turn to finish first. While a turn runs the composer shows a "Stop" button instead of
// "Send"; that button is the signal.
import { expect, type Locator, type Page } from "@playwright/test";

/** The composer's Stop button: shown exactly while a turn is submitted or streaming. */
const stopButton = (page: Page): Locator => page.getByRole("button", { name: "Stop", exact: true });

/** Messages the visitor has sent in this chat. */
const sentMessages = (page: Page): Locator => page.getByRole("article", { name: "Message from user" });

/** Waits until Genie's current turn (if any) is done, so the next message is not dropped. */
export async function turnFinished(page: Page): Promise<void> {
  await expect(stopButton(page)).toHaveCount(0);
}

/**
 * Types a message and sends it with Enter, after the previous turn has finished. Waits until the message shows
 * in the chat, so a dropped message fails here with a clear error instead of a timeout several steps later.
 */
export async function say(page: Page, text: string): Promise<void> {
  await turnFinished(page);
  const before = await sentMessages(page).count();
  const box = page.getByRole("textbox").last();
  await box.fill(text);
  await box.press("Enter");
  await expect(sentMessages(page)).toHaveCount(before + 1);
}
