import { expect, type Page } from "@playwright/test";

/** Denemelerin kullanıcısı. Şifresi kodda durmaz, her kurulumda ortam değişkeninden gelir. */
export const NAME = process.env.NETWATCH_TEST_USER ?? "deneme";
export const PASSWORD = process.env.NETWATCH_TEST_PASSWORD ?? "";
/** Girişin çerezi buraya yazılır, bütün testler onu kullanır. */
export const SESSION = "test-results/oturum.json";

export const entry = (page: Page) => page.getByRole("dialog", { name: /Giriş yap|İlk kullanıcı/ });

export async function signIn(page: Page, password = PASSWORD) {
  await entry(page).getByLabel("Kullanıcı adı").fill(NAME);
  await entry(page).getByLabel("Şifre").fill(password);
  await entry(page).getByRole("button", { name: "Giriş yap" }).click();
}

export async function expectPanel(page: Page) {
  await expect(entry(page)).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Cihazlar" }).getByRole("link").first(),
  ).toBeVisible();
}
