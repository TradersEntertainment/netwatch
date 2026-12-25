import { expect, test, type Page } from "@playwright/test";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const checkedAt = "2026-12-24T10:00:00Z";
const device = (id: number, name: string) => ({
  id,
  name,
  target: {
    address: `192.0.2.${id}`,
    protocol: "MODBUS_TCP",
    port: 502,
    unitId: 1,
    community: null,
    timeoutMs: 3000,
  },
  modelId: null,
  intervalSeconds: 30,
  latencyWarnMs: null,
  enabled: true,
  state: "OK",
  consecutiveFailures: 0,
  last: {
    checkedAt,
    reason: null as string | null,
    latencyMs: 12 as number | null,
    pingReplied: null,
    detail: null,
  },
  lastAnsweredAt: checkedAt,
  values: null,
  valuesReadAt: null,
});
type FakeDevice = ReturnType<typeof device>;

function fail(broken: FakeDevice) {
  broken.state = "ERISILEMEZ";
  broken.consecutiveFailures = 3;
  broken.last = { ...broken.last, reason: "NO_RESPONSE", latencyMs: null };
}

/** Bozulup düzelebilen sunucu. "page" liste yerine bir sayfa, "silent" hiç cevap göndermez. */
async function serve(page: Page, count = 4) {
  const names = ["Kazan", "Pompa", "Motor", "Vana"];
  const server = {
    mode: "up" as "up" | "down" | "page" | "silent",
    asked: 0,
    devices: Array.from({ length: count }, (_, i) =>
      device(i + 1, names[i] ?? `Kazan dairesi ${i + 1}`),
    ),
  };
  const answers: Record<string, unknown> = {
    "/api/devices": server.devices,
    "/api/models": [{ id: 1, name: "Sayaç", kind: "MODBUS", points: [] }],
  };
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/devices") server.asked++;
    if (server.mode === "down") return route.abort();
    if (server.mode === "silent") return;
    if (server.mode === "page")
      return route.fulfill({ contentType: "text/html", body: "<h1>Bakım</h1>" });
    return route.fulfill({ json: answers[pathname] ?? [] });
  });
  return server;
}

const BAND = /^Sunucuya ulaşılamıyor\. Son bilgi \d\d:\d\d:\d\d$/;
const band = (page: Page) => page.getByText(BAND);
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const opened = (page: Page) => page.getByRole("main").getByRole("heading", { level: 2 });
const icon = (page: Page) => page.locator("link[rel=icon]").getAttribute("href");
const color = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).color);

test("sunucu gidince eski durumlar doğru gibi durmaz, dönünce kendiliğinden düzelir", async ({
  page,
}) => {
  const server = await serve(page);
  await page.goto("/");
  await expect(title(page)).toHaveText("4 cihazın hepsi çalışıyor");
  await expect(page.locator(".lamp-on")).toHaveClass(/lamp-ok/);
  const [green, okIcon] = [await color(page, ".mark.is-ok"), await icon(page)];

  server.mode = "page"; // liste olmayan cevap da cevap sayılmaz
  await expect(band(page)).toBeVisible();
  await expect(title(page)).toHaveText("Cihazların durumu bilinmiyor");
  await expect(page.locator(".lamp-on")).toHaveCount(0);
  await expect(page).toHaveTitle(/^Sunucuya ulaşılamıyor/);
  const grey = await color(page, ".group-head .soft");
  expect(await color(page, ".mark.is-ok")).toBe(grey);
  // Kutuya yeni yazılan hata eski bir durum değildir, ipucu gibi durmaz
  await page.getByLabel("Slave ID").fill("");
  await page.getByRole("button", { name: "Değeri oku" }).click();
  await expect(page.locator(".pane .field-error")).toBeVisible();
  expect(await color(page, ".pane .field-error")).not.toBe(grey);
  const lostIcon = await icon(page);
  expect(lostIcon).not.toBe(okIcon);

  server.mode = "up";
  await expect(title(page)).toHaveText("4 cihazın hepsi çalışıyor");
  await expect(band(page)).toHaveCount(0);
  await expect(page.locator(".lamp-on")).toHaveClass(/lamp-ok/);
  expect(await color(page, ".mark.is-ok")).toBe(green);
  await expect.poll(() => icon(page)).toBe(okIcon);

  fail(server.devices[1]);
  await expect(title(page)).toHaveText("Pompa: erişilemiyor");
  await expect.poll(async () => [okIcon, lostIcon].includes(await icon(page))).toBe(false);
});

test("sunucu gidince ölçülen değerler de eski görünür", async ({ page }) => {
  const server = await serve(page, 1);
  const reading = { name: "Gerilim", unit: "V", value: "230.1", numeric: true, failure: null };
  Object.assign(server.devices[0], { modelId: 1, values: [reading], valuesReadAt: checkedAt });
  await page.goto("/");
  const values = page.getByRole("region", { name: "Değerler" });
  await expect(values).toContainText("Her kontrolde yeniden okunur.");
  const fresh = await color(page, ".values .reading");

  server.mode = "down";
  await expect(band(page)).toBeVisible();
  await expect(values.getByRole("paragraph")).toHaveText(/^Son okuma [^.]+\.$/);
  expect(await color(page, ".values .reading")).not.toBe(fresh);
  server.mode = "up";
  await expect(values).toContainText("Her kontrolde yeniden okunur.");
});

test("kaçan tek cevapta ekranda hiçbir şey oynamaz", async ({ page }) => {
  await page.clock.install();
  const server = await serve(page);
  await page.goto("/");
  await expect(title(page)).toBeVisible();
  const places = page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const seen = new Set<number>();
        const look = () => seen.add(document.querySelector(".body")!.getBoundingClientRect().top);
        const observer = new MutationObserver(look);
        observer.observe(document.querySelector(".app")!, { childList: true, subtree: true });
        look();
        window.addEventListener("bitti", () => resolve([...seen]), { once: true });
      }),
  );
  // Arkadaki sekmede sorular seyrektir, son bilgi biraz eskiyken de tek kaçan cevap sayılmaz
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.waitForTimeout(1000); // yoldaki soru bitsin
  const missed = page.waitForEvent("requestfailed");
  server.mode = "down";
  await page.clock.fastForward(12_000);
  await missed;
  server.mode = "up";
  await page.clock.resume();
  const { asked } = server;
  await expect.poll(() => server.asked).toBeGreaterThan(asked + 1);
  await expect(band(page)).toHaveCount(0);
  await expect(page.locator(".live").first()).toHaveText("Canlı");
  await page.evaluate(() => window.dispatchEvent(new Event("bitti")));
  expect(await places).toHaveLength(1);
});

test("zaman sınırına takılan tek soru yeter", async ({ page }) => {
  const server = await serve(page);
  await page.goto("/");
  await expect(title(page)).toBeVisible();
  const warned = page.waitForFunction(() => document.querySelector(".app-lost .notice"));
  server.mode = "silent";
  const { asked } = server;
  await expect.poll(() => server.asked).toBe(asked + 1);
  server.mode = "up"; // sonraki soru cevap alır
  await warned;
  await expect(band(page)).toHaveCount(0);
});

test("gece yarısı geçince şerit son bilginin gününü de yazar", async ({ page }) => {
  await page.clock.install({ time: "2026-12-24T17:32:00+03:00" });
  const server = await serve(page);
  await page.goto("/");
  await expect(title(page)).toBeVisible();
  server.mode = "down";
  await expect(band(page)).toBeVisible();
  await page.clock.fastForward("15:00:00");
  await expect(page.locator(".notice")).toHaveText(/Son bilgi 24 Aralık 17:32$/);
});

test("sunucu kapalıyken açılan sayfa bunu söyler, liste sonra kendiliğinden gelir", async ({
  page,
}) => {
  await page.clock.install();
  const server = await serve(page);
  server.mode = "down";
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByText("Sunucuya ulaşılamıyor", { exact: true })).toBeVisible();
  await expect(main.getByText("Cihazlar yükleniyor")).toHaveCount(0);
  await expect(page).toHaveTitle(/^Sunucuya ulaşılamıyor/);

  // Ağ dönünce sıradaki soru beklenmez: saat dururken de sorulur
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.waitForTimeout(1000); // yoldaki soru bitsin
  server.mode = "up";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(title(page)).toHaveText("4 cihazın hepsi çalışıyor");
  await expect(page.getByRole("button", { name: "Cihaz modelleri 1" })).toBeVisible();
});

test("telefonda uyarı şeridi listede de cihazda da ekranda kalır, tek satırdır", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const server = await serve(page, 30);
  await page.goto("/");
  await expect(title(page)).toBeVisible();
  server.mode = "down";
  await expect(band(page)).toBeVisible();
  // Yazı tipi her sistemde aynı çizilmez, sayfa yarım piksel kaymış olabilir
  const stays = async () => {
    await expect(band(page)).toBeInViewport({ ratio: 0.98 });
    const { y, height } = (await band(page).boundingBox())!;
    expect(Math.abs(y)).toBeLessThan(0.5);
    expect(height).toBe(34);
  };
  await page.evaluate(() => window.scrollTo(0, 1200));
  await stays();

  await page.getByRole("link", { name: /Kazan dairesi 20/ }).click();
  await expect(opened(page)).toHaveText("Kazan dairesi 20");
  await page.evaluate(() => window.scrollTo(0, 300));
  await stays();
  const back = page.getByRole("button", { name: "Cihazlar" });
  expect((await back.boundingBox())!.y).toBeGreaterThanOrEqual(34);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("ekranın başında kimse yokken kopan cihaz sağda açılır", async ({ page }) => {
  await page.clock.install();
  const server = await serve(page);
  await page.goto("/");
  await expect(opened(page)).toHaveText("Kazan");

  fail(server.devices[1]);
  await expect(title(page)).toHaveText("Pompa: erişilemiyor");
  await expect(opened(page)).toHaveText("Kazan"); // biri az önce buradaydı

  const again = page.getByRole("button", { name: "Şimdi dene" });
  await again.focus();
  await page.clock.fastForward(61_000);
  fail(server.devices[0]);
  await expect(title(page)).toHaveText("2 cihaza erişilemiyor");
  await expect(again).toBeFocused(); // kopan zaten açık olandı, sağ taraf değişmedi

  fail(server.devices[2]);
  await expect(opened(page)).toHaveText("Motor");
  await expect(page.getByRole("main")).toBeFocused(); // odaklı düğme eski cihazla birlikte gitti

  await page.keyboard.press("Shift");
  fail(server.devices[3]);
  await expect(title(page)).toHaveText("4 cihaza erişilemiyor");
  await expect(opened(page)).toHaveText("Motor");
});

test("aynı arızaya sonradan katılan cihaz sağ tarafı değiştirmez", async ({ page }) => {
  await page.clock.install();
  const server = await serve(page, 7);
  const silence = (broken: FakeDevice) => {
    fail(broken);
    const last = { ...broken.last, checkedAt: "2026-12-24T10:01:30Z", reason: "TIMEOUT" };
    Object.assign(broken, { last, firstFailedAt: "2026-12-24T10:00:30Z" });
  };
  await page.goto("/");
  await expect(opened(page)).toHaveText("Kazan");
  await page.clock.fastForward(61_000);
  silence(server.devices[1]);
  await expect(opened(page)).toHaveText("Pompa");
  silence(server.devices[2]);
  await expect(opened(page)).toHaveText("Motor"); // iki cihaz rastlantı olabilir
  for (const i of [3, 4]) {
    silence(server.devices[i]);
    await expect(title(page)).toHaveText(`${i} cihaza erişilemiyor`);
  }
  await expect(page.getByRole("button", { name: /192\.0\.2\.x ağında 4 cihaz/ })).toBeVisible();
  await expect(opened(page)).toHaveText("Motor");
});

test("elle açılan cihaz ve açık pencere kimse yokken de yerinde kalır", async ({ page }) => {
  await page.clock.install();
  const server = await serve(page);
  await page.goto("/");
  await expect(opened(page)).toHaveText("Kazan");
  await page.getByRole("button", { name: "Cihaz ekle" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.clock.fastForward(61_000);
  fail(server.devices[1]);
  await expect(page.locator("h1")).toHaveText("Pompa: erişilemiyor");
  await expect(page.locator("#acik-cihaz")).toHaveText("Kazan");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 500 });
  await page.getByRole("link", { name: /Vana/ }).click();
  await expect(opened(page)).toHaveText("Vana");
  const pane = page.getByRole("main");
  await pane.evaluate((element) => element.scrollTo(0, 100));
  await page.clock.fastForward(61_000);
  fail(server.devices[2]);
  await expect(title(page)).toHaveText("2 cihaza erişilemiyor");
  await expect(opened(page)).toHaveText("Vana");
  expect(await pane.evaluate((element) => element.scrollTop)).toBe(100);
});
