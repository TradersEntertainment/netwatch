import { expect, test } from "@playwright/test";
import { entry, expectPanel, NAME, PASSWORD, SESSION, signIn } from "./giris.ts";

/** Öbür testlerden önce çalışır. Yeni kurulumda ilk kullanıcıyı ekrandan oluşturur. */
test("ilk açılışta kullanıcı oluşturulur", async ({ page, request }) => {
  expect(PASSWORD, "NETWATCH_TEST_PASSWORD ortam değişkenine bir şifre yaz").not.toBe("");
  const answer = await request.get("/api/devices");
  expect(answer.status()).toBe(401);
  await page.goto("/");
  await expect(entry(page)).toBeVisible();
  if ((await answer.json()).setup) {
    const create = entry(page).getByRole("button", { name: "Oluştur ve gir" });
    const password = entry(page).getByLabel("Şifre", { exact: true });
    const again = entry(page).getByLabel("Şifre, bir daha");
    await expect(entry(page).getByLabel("Kullanıcı adı")).toBeFocused();
    await entry(page).getByLabel("Kullanıcı adı").fill(NAME);
    await password.fill("kısa");
    await again.fill("kisa");
    await create.click();
    await expect(again).toHaveAccessibleDescription("İki şifre aynı değil");
    await expect(again).toBeFocused();
    await again.fill("kısa");
    await create.click();
    await expect(password).toHaveAccessibleDescription("Şifre en az 10 karakter olmalı");
    await password.fill(PASSWORD);
    await again.fill(PASSWORD);
    await create.click();
  } else {
    await signIn(page); // bu kurulum daha önce de denenmiş
  }
  await expectPanel(page);
  await page.context().storageState({ path: SESSION });
});
