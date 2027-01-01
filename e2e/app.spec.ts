import { test, expect, type Locator, type Page } from "@playwright/test";

// What the page must do, whatever it is built with. The React version has to
// pass these same tests.

const nowPlaying = (page: Page) => page.locator("#now-playing");
const results = (page: Page) => page.locator("#results").getByRole("button");
const currentTime = (page: Page) =>
  page.locator("audio").evaluate((el: HTMLAudioElement) => el.currentTime);

// Demo albums have one track each, so search results are our longer queue
async function searchForSeveral(page: Page) {
  await page.goto("/");
  await page.getByRole("searchbox").fill("e");
  await expect(results(page).nth(1)).toBeVisible();
}

async function expectPlaying(page: Page, row: Locator) {
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(row).toContainText((await nowPlaying(page).textContent())!);
}

test("search shows matches, and clearing it brings the albums back", async ({ page }) => {
  await page.goto("/");
  const albums = page.getByRole("heading", { name: "Albums" });
  await expect(albums).toBeVisible();

  await page.getByRole("searchbox").fill("gravity");
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toContainText("Josh Woodward");
  await expect(albums).toBeHidden();

  await page.getByRole("searchbox").fill("zzzznotasong");
  await expect(page.getByText("No matches")).toBeVisible();
  await expect(results(page)).toHaveCount(0);

  await page.getByRole("searchbox").fill("");
  await expect(albums).toBeVisible();
  await expect(page.getByText("No matches")).toBeHidden();
});

test("the All albums button and the browser's back and forward work", async ({ page }) => {
  await page.goto("/");
  const albums = page.getByRole("heading", { name: "Albums" });
  const album = page.getByRole("heading", { name: "Prelude" });

  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await expect(album).toBeVisible();
  await expect(albums).toBeHidden();

  await page.getByRole("button", { name: "All albums" }).click();
  await expect(albums).toBeVisible();
  await expect(album).toBeHidden();

  await page.goBack();
  await expect(album).toBeVisible();
  await page.goForward();
  await expect(albums).toBeVisible();
});

test("an album's link can be opened directly", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await expect(page.getByRole("heading", { name: "Prelude" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Prelude" })).toBeVisible();
});

test("next and previous move through the list", async ({ page }) => {
  await searchForSeveral(page);
  await results(page).nth(0).click();
  await expectPlaying(page, results(page).nth(0));

  await page.getByRole("button", { name: "Next track" }).click();
  await expectPlaying(page, results(page).nth(1));
  await expect(results(page).nth(0)).not.toHaveAttribute("aria-current", "true");

  await page.getByRole("button", { name: "Previous track" }).click();
  await expectPlaying(page, results(page).nth(0));
});

test("when a track ends, the next one starts", async ({ page }) => {
  await searchForSeveral(page);
  await results(page).nth(0).click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0);

  // Skip to just before the end instead of listening to the whole song
  await page.locator("audio").evaluate((el: HTMLAudioElement) => {
    el.currentTime = el.duration - 0.5;
  });
  await expectPlaying(page, results(page).nth(1));
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0);
});

test("shuffle starts playing the album", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(nowPlaying(page)).toContainText("Kelly Latimore");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0);
});

test("music keeps playing when you leave the album page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await page.locator("#tracks").getByRole("button").first().click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);

  await page.getByRole("button", { name: "All albums" }).click();
  await expect(page.getByRole("heading", { name: "Albums" })).toBeVisible();
  const before = await currentTime(page);
  expect(before).toBeGreaterThan(0.5); // did not restart
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
});

test("an album links to its artist, with a bio and their albums", async ({ page }) => {
  // Made-up info, so the test never depends on TheAudioDB
  await page.route("**/api/artists/*/info", (route) =>
    route.fulfill({
      json: {
        bio: "A test biography.",
        genre: "Jazz",
        image: null,
        url: null,
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Kelly Latimore" }).click();
  await page.getByRole("link", { name: "Kelly Latimore" }).click();

  await expect(page.getByRole("heading", { name: "Kelly Latimore" })).toBeVisible();
  await expect(page.getByText("A test biography.")).toBeVisible();
  await page.locator("#artist").getByRole("button", { name: "Prelude" }).click();
  await expect(page.locator("#album-title")).toHaveText("Prelude");
});
