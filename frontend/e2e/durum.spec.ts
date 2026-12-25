import { expect, test, type Page } from "@playwright/test";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const checkedAt = "2026-12-24T10:00:00Z";
const silent = {
  checkedAt,
  reason: "NO_RESPONSE",
  latencyMs: null,
  pingReplied: null,
  detail: null,
};
const pump = {
  id: 1,
  name: "Yeni pompa PLC",
  target: {
    address: "192.0.2.50",
    protocol: "MODBUS_TCP",
    port: 502,
    unitId: 1,
    community: null,
    timeoutMs: 3000,
  },
  modelId: null as number | null,
  intervalSeconds: 30,
  latencyWarnMs: null,
  enabled: true,
  state: null as string | null,
  consecutiveFailures: 1,
  last: silent,
  lastAnsweredAt: null as string | null,
  values: null,
  valuesReadAt: null,
};

async function open(page: Page, device: typeof pump) {
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/devices") return route.fulfill({ json: [device] });
    return route.fulfill({ json: pathname.endsWith("/results") ? [silent] : [] });
  });
  await page.goto("/#cihaz-1");
}
const lampOn = (page: Page) => page.locator(".lamp-on");

test("yeni cihazın ilk hatası sarı ışıkla hemen görünür, üçüncüde kırmızı olur", async ({
  page,
}) => {
  const device = { ...pump };
  await open(page, device);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Yeni pompa PLC: kontrol başarısız");
  await expect(lampOn(page)).toHaveClass(/lamp-warn/);
  await expect(
    page.getByRole("main").getByText("Kontrol başarısız", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Son 1 kontrol başarısız")).toBeVisible();
  await expect(page.getByRole("region", { name: "Teşhis" })).toContainText(
    "Cihaz yeni eklendiyse büyük ihtimalle Slave ID yanlış.",
  );

  Object.assign(device, { state: "ERISILEMEZ", consecutiveFailures: 3 });
  await expect(title).toHaveText("Yeni pompa PLC: erişilemiyor");
  await expect(lampOn(page)).toHaveClass(/lamp-down/);
});

test("daha önce cevap veren cihazda Slave ID suçlanmaz", async ({ page }) => {
  const down = { state: "ERISILEMEZ", consecutiveFailures: 3, lastAnsweredAt: checkedAt };
  await open(page, { ...pump, ...down });
  const diagnosis = page.getByRole("region", { name: "Teşhis" });
  await expect(diagnosis).toContainText("Cihaz bu ayarla daha önce cevap verdi");
  await expect(diagnosis).toContainText("Yeniden başlatmadan önce sahadakilere sor.");
  await expect(diagnosis.getByText("Slave ID doğru mu?")).toHaveCount(0);
});
