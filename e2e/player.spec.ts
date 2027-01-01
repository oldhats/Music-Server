import { test, expect } from "@playwright/test";

test("open an album, press play, and the music moves", async ({ page }) => {
  await page.goto("/");

  // Find things the way a person does: by what they say on screen
  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await expect(page.locator("#album-title")).toHaveText("Prelude");

  const audio = page.locator("audio");
  const currentTime = () => audio.evaluate((el: HTMLAudioElement) => el.currentTime);
  expect(await currentTime()).toBe(0);

  // In this app, clicking a track is "play"
  await page.locator("#tracks").getByRole("button", { name: "Prelude" }).click();
  await expect(page.locator("#now-playing")).toContainText("Kelly Latimore");

  // Loading takes an unknown time, so keep asking instead of sleeping.
  // The clock only passes 1s if the file was found, streamed, decoded and played.
  await expect.poll(currentTime).toBeGreaterThan(1);
});
