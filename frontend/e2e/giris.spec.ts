import { expect, test, type Page } from "@playwright/test";
import { entry, expectPanel, NAME, PASSWORD, signIn } from "./giris.ts";

/** Her test kendi oturumunu açar, öbür testlerinki çıkış yapılınca kapanmasın. */
test.use({ storageState: { cookies: [], origins: [] } });

test("yanlış şifre içeri almaz, doğrusu alır, çıkınca panel kapanır", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Giriş - NetWatch");
  await expect(entry(page).getByLabel("Şifre, bir daha")).toHaveCount(0);
  await signIn(page, "yanlış şifre");
  const password = entry(page).getByLabel("Şifre");
  await expect(password).toHaveAccessibleDescription("Kullanıcı adı ya da şifre yanlış");
  await expect(password).toBeFocused();
  await expect(page.locator(".row")).toHaveCount(0); // örtünün altında da cihaz yoktur

  await password.fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expectPanel(page);
  await expect(page).not.toHaveTitle("Giriş - NetWatch");
  await page.reload();
  await expectPanel(page);

  await page.getByRole("button", { name: "Çıkış yap" }).click();
  await expect(entry(page)).toBeVisible();
  await expect(page.locator(".row")).toHaveCount(0);
  expect((await page.request.get("/api/devices")).status()).toBe(401);
});

test("oturum bitince yarım kalan form kaybolmaz", async ({ page }) => {
  await page.goto("/");
  await signIn(page);
  await expectPanel(page);
  await page.getByRole("button", { name: "Cihaz ekle" }).click();
  const form = page.getByRole("dialog", { name: "Cihaz ekle" });
  await expect(form).not.toHaveClass(/enter-active/);
  const address = form.getByLabel("IP adresi");
  await address.fill("192.0.2.77");

  expect((await page.request.post("/api/logout")).status()).toBe(204);
  await expect(entry(page)).toBeVisible();
  const covered = await address.evaluate((box) => {
    const { x, y, width, height } = box.getBoundingClientRect();
    return Boolean(document.elementFromPoint(x + width / 2, y + height / 2)?.closest(".entry"));
  });
  expect(covered).toBe(true);
  await expect(entry(page).getByLabel("Kullanıcı adı")).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
  await expect(entry(page)).toBeVisible();

  await signIn(page);
  await expect(entry(page)).toHaveCount(0);
  await expect(address).toHaveValue("192.0.2.77");
  await expect(address).toBeFocused();
});

test("başka sekmede girilince bu sekme de açılır", async ({ page, context }) => {
  await page.goto("/");
  await expect(entry(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await signIn(other);
  await expectPanel(other);
  await expectPanel(page);
});

/** Kullanıcısı hiç olmayan sunucu */
async function openFresh(page: Page) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status: 401, json: { detail: "Önce giriş yap", setup: true } }),
  );
  await page.goto("/");
  await expect(entry(page)).toBeVisible();
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [320, 568],
]) {
  test(`${width}x${height}: iki giriş ekranı da sığar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(entry(page)).toBeVisible();
    await page.screenshot({ path: `ekran/giris-${width}.png` });
    await openFresh(page);
    await entry(page).getByLabel("Kullanıcı adı").fill(NAME);
    await page.screenshot({ path: `ekran/ilk-kullanici-${width}.png` });
    const button = entry(page).getByRole("button", { name: "Oluştur ve gir" });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await entry(page).evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
  });
}

for (const width of [320, 360, 390, 430]) {
  test(`${width} piksel telefonda çıkış düğmesiyle üst şerit tek sıradır`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/");
    await signIn(page);
    await expectPanel(page);
    await page.screenshot({ path: `ekran/ust-serit-${width}.png` });
    const middle = async (selector: string) => {
      const { y, height } = (await page.locator(selector).boundingBox())!;
      return y + height / 2;
    };
    expect(Math.abs((await middle(".brand")) - (await middle(".tools")))).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
