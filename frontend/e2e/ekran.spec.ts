import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Register sırası ayarının ekran görüntüleri: önce yanlış, sonra doğru sırayla. ekran/ klasörüne
 * yazılır, GitHub'da "ekran-goruntuleri" adıyla iner. Simülatördeki 3 numaralı cihaz CDAB yayınlar.
 */
const NAME = "Deneme ters sıralı analizör";
const target = {
  address: "198.51.100.10",
  protocol: "MODBUS_TCP",
  port: 5020,
  unitId: 3,
  timeoutMs: 1000,
};
const model = (order: string) => ({
  name: NAME,
  kind: "MODBUS",
  points: [
    { name: "Gerilim L1", unit: "V", address: 0, format: "FLOAT32" },
    { name: "Akım L1", unit: "A", address: 6, format: "FLOAT32" },
    { name: "Aktif güç", unit: "kW", address: 12, format: "FLOAT32" },
    { name: "Frekans", unit: "Hz", address: 18, format: "FLOAT32" },
    { name: "Tüketim", unit: "kWh", address: 20, format: "UINT32", scale: 0.1 },
  ].map(({ address, format, ...point }) => ({
    ...point,
    modbus: { registerType: "INPUT_REGISTER", registerAddress: address, format, order },
  })),
});

async function clean(request: APIRequestContext) {
  for (const path of ["/api/devices", "/api/models"])
    for (const { id, name } of await (await request.get(path)).json())
      if (name === NAME) await request.delete(`${path}/${id}`);
}
test.beforeEach(({ request }) => clean(request));
test.afterEach(({ request }) => clean(request));

const picture = (page: Page, name: string) => page.screenshot({ path: `ekran/${name}.png` });

test("yanlış ve doğru register sırasının ekran görüntüleri", async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const modelId = (await (await request.post("/api/models", { data: model("ABCD") })).json()).id;
  const input = { name: NAME, target, modelId, intervalSeconds: 3600, enabled: true };
  const { id } = await (await request.post("/api/devices", { data: input })).json();
  await page.goto(`/#cihaz-${id}`);
  const values = page.getByRole("region", { name: "Değerler" });
  const voltage = values.getByRole("definition").first();
  await expect(voltage).toBeVisible();
  await expect(voltage).not.toHaveText(/^2[23]\d(,\d+)?\s*V$/);

  const readTest = page.getByRole("region", { name: "Okuma testi" });
  const choose = async (label: string, option: string) => {
    await readTest.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  const read = async () => {
    await readTest.getByRole("button", { name: "Değeri oku" }).click();
    await expect(readTest.getByText("Değer okundu")).toBeVisible();
  };
  await choose("Register tipi", "Input register");
  await choose("Veri tipi", "FLOAT32, ondalıklı");
  await read();
  await picture(page, "1-yanlis-sira-ABCD");

  await request.put(`/api/models/${modelId}`, { data: model("CDAB") });
  await expect(voltage).toHaveText(/^2[23]\d(,\d+)?\s*V$/);
  await choose("Register sırası", "CDAB");
  await read();
  await expect(readTest.locator(".value")).toHaveText(/^2[23]\d(,\d+)?$/);
  await picture(page, "2-dogru-sira-CDAB");

  await values.getByRole("button", { name: "Modeli düzenle" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByLabel("Ekle", { exact: true }).first().fill("-5");
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [900, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await picture(page, `3-model-${width}`);
  }
  await page.keyboard.press("Escape");
  await readTest.scrollIntoViewIfNeeded();
  await picture(page, "4-okuma-testi-390");
});
