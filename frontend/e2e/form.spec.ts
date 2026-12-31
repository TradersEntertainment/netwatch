import { expect, test, type Locator, type Page } from "@playwright/test";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const checkedAt = "2026-12-24T10:00:00Z";
const silent = {
  checkedAt,
  reason: "NO_RESPONSE",
  latencyMs: null,
  pingReplied: null,
  detail: null,
};
const refused = { ...silent, reason: "REFUSED" };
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
  modelId: null,
  intervalSeconds: 30,
  latencyWarnMs: null as number | null,
  enabled: true,
  state: null as string | null,
  consecutiveFailures: 1,
  last: silent,
  lastAnsweredAt: null as string | null,
  values: null,
  valuesReadAt: null,
};
const analyzer = { id: 1, name: "Enerji analizörü", kind: "MODBUS", points: [] };

interface Answers {
  device?: typeof pump;
  check?: object;
  /** Boşsa model listesi alınamaz. */
  models?: object[] | null;
  /** Kaydın hata cevabı. Yoksa kayıt başarılıdır. */
  refusal?: object;
}
async function open(page: Page, answers: Answers = {}) {
  const { device = pump, check = silent, models = [analyzer], refusal } = answers;
  const devices = [device];
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/check") return route.fulfill({ json: check });
    if (pathname === "/api/models") return models ? route.fulfill({ json: models }) : route.abort();
    if (pathname.endsWith("/results")) return route.fulfill({ json: [] });
    if (route.request().method() === "GET") return route.fulfill({ json: devices });
    if (refusal) return route.fulfill({ status: 400, json: refusal });
    devices.push({ ...pump, ...route.request().postDataJSON(), id: devices.length + 1 });
    return route.fulfill({ json: devices.at(-1) });
  });
  await page.goto("/");
}

const nameBox = (form: Locator) => form.getByLabel("Ad", { exact: true });
/** Açılış bitince odak "Ad" kutusuna gider, ondan önce yazılan oraya kaçar. */
async function openForm(page: Page) {
  await page.getByRole("button", { name: "Cihaz ekle" }).click();
  const form = page.getByRole("dialog");
  await expect(form).not.toHaveClass(/enter-active/);
  await expect(nameBox(form)).toBeFocused();
  return form;
}
async function attempt(form: Locator) {
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Sırayla bunlara bak")).toBeVisible();
}
async function edit(page: Page) {
  await page.getByRole("button", { name: "Yeni pompa PLC cihazını düzenle" }).click();
  return page.getByRole("dialog");
}

const SUSPECT = "Önce bunu kontrol et.";
const overflow = (form: Locator) =>
  form.locator(".p-dialog-content").evaluate((box) => box.scrollWidth - box.clientWidth);

for (const [width, height] of [
  [1366, 768],
  [390, 844],
  [360, 740],
]) {
  test(`${width}x${height}: deneme sonucu düzeltilecek kutuyla birlikte görünür`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const form = await openForm(page);
    await form.getByLabel("IP adresi").fill("192.0.2.50");
    await attempt(form);
    const inside = (part: Locator) =>
      part.evaluate((element) => {
        const area = element.closest(".p-dialog-content")!.getBoundingClientRect();
        const { top, bottom } = element.getBoundingClientRect();
        return top >= area.top && bottom <= area.bottom;
      });
    await expect.poll(() => inside(form.getByLabel("Slave ID"))).toBe(true);
    await expect.poll(() => inside(form.locator(".checks li").last())).toBe(true);
    expect(await overflow(form)).toBe(0);
  });
}

test("başarısız deneme yanlış kutuyu gösterir, odak düğmede kalır", async ({ page }) => {
  await open(page);
  const form = await openForm(page);
  const unitId = form.getByLabel("Slave ID");
  await form.getByLabel("IP adresi").fill("192.0.2.50");
  await attempt(form);
  await expect(unitId).toHaveAccessibleDescription(SUSPECT);
  await expect(form.getByText(SUSPECT)).toHaveCount(1);
  await expect(form.getByRole("button", { name: "Bağlantıyı dene" })).toBeFocused();
  await expect(form.getByRole("list", { name: "Bağlantı adımları" })).toHaveText(
    /Ağ\s*tamam\s*Port 502\s*tamam\s*Modbus\s*takıldı/,
  );

  await unitId.fill("2"); // sonuç eski ayarındı
  await expect(form.getByText(SUSPECT)).toHaveCount(0);
});

test("dar telefonda kırmızı etiket tek satırdır, hiçbir şey taşmaz", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { check: refused });
  const form = await openForm(page);
  await form.getByLabel("Port").fill("65535");
  await attempt(form);
  await expect(form.getByLabel("Port")).toHaveAccessibleDescription(SUSPECT);
  const tag = form.locator(".step-fail .step-text");
  await expect(tag).toHaveText("Port 65535");
  expect((await tag.boundingBox())!.height).toBeLessThan(30);
  expect(await overflow(form)).toBe(0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await overflow(form)).toBe(0);
});

test("düzenlerken odak büyük ihtimalle yanlış olan kutudadır", async ({ page }) => {
  await open(page);
  const form = await edit(page);
  await expect(form.getByLabel("Slave ID")).toBeFocused();
  await expect(form.getByLabel("Slave ID")).toHaveAccessibleDescription(SUSPECT);
});

test("daha önce cevap vermiş cihazda kutu gösterilmez", async ({ page }) => {
  await open(page, { device: { ...pump, state: "OK", lastAnsweredAt: checkedAt } });
  const form = await edit(page);
  await expect(nameBox(form)).toBeFocused();
  await expect(form.getByText(SUSPECT)).toHaveCount(0);
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Port açık ama Modbus cevap vermiyor")).toBeVisible();
  await expect(form.getByText(SUSPECT)).toHaveCount(0);

  // Bekleme süresi değişince de soru aynı yere gider
  await form.getByText("Diğer ayarlar").click();
  await form.getByLabel("Bekleme süresi").fill("5000");
  await attempt(form);
  await expect(form.getByText(SUSPECT)).toHaveCount(0);
  await form.getByLabel("Slave ID").fill("2");
  await attempt(form);
  await expect(form.getByLabel("Slave ID")).toHaveAccessibleDescription(SUSPECT);
});

test("daha önce çalışan ayarla deneme tutmazsa ayar suçlanmaz, ayar değişirse suçlanır", async ({
  page,
}) => {
  await open(page, { device: { ...pump, state: "ERISILEMEZ", lastAnsweredAt: checkedAt } });
  await page.getByRole("button", { name: "Düzenle" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Cihaz bu ayarla daha önce cevap verdi")).toBeVisible();
  await expect(form.getByText("Slave ID doğru mu?")).toHaveCount(0);
  await expect(form.getByText("Önce bunu kontrol et.")).toHaveCount(0);

  await form.getByLabel("Slave ID").fill("9");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Slave ID doğru mu?")).toBeVisible();
  await expect(form.getByText("Önce bunu kontrol et.")).toBeVisible();
});

test("kayıtlı community gösterilmez, yazılmazsa da yollanmaz", async ({ page }) => {
  const target = { ...pump.target, protocol: "SNMP_V2C", port: 161, unitId: null! };
  delete (target as Partial<typeof target>).community; // sunucu bu alanı hiç yollamaz
  await open(page, { device: { ...pump, target, last: { ...silent, reason: "TIMEOUT" } } });
  const form = await edit(page);
  const community = form.getByLabel("Community");
  await expect(community).toHaveValue("");
  await expect(community).toHaveAttribute("placeholder", "Kayıtlı");
  await expect(community).toHaveAccessibleDescription("Boş bırakırsan değişmez.");

  const sent = async (button: string) => {
    const request = page.waitForRequest((one) => one.method() !== "GET");
    await form.getByRole("button", { name: button }).click();
    return request;
  };
  let request = await sent("Bağlantıyı dene");
  expect(new URL(request.url()).searchParams.get("deviceId")).toBe("1");
  expect(request.postDataJSON().community).toBeNull();

  await form.getByLabel("IP adresi").fill("192.0.2.51");
  await expect(community).toHaveAccessibleDescription("Adres ya da port değişti, yeniden yaz.");
  await expect(community).not.toHaveAttribute("placeholder");
  await community.fill("yeni-ad");
  request = await sent("Kaydet");
  expect(request.postDataJSON().target).toMatchObject({
    address: "192.0.2.51",
    community: "yeni-ad",
  });
});

test("telefonda düzenlemek klavyeyi kendiliğinden açmaz", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { device: { ...pump, state: "OK", lastAnsweredAt: checkedAt } });
  await page.getByRole("link", { name: /Yeni pompa PLC/ }).click();
  const form = await edit(page);
  await expect(form.getByRole("button", { name: "Kapat" })).toBeFocused();
  // Daha küçük yazılı kutuya dokununca iPhone sayfayı büyütüyor
  await expect(form.getByLabel("IP adresi")).toHaveCSS("font-size", "16px");
});

test("yarım kalan form durur, Temizle boşaltır, kaydedilince silinir", async ({ page }) => {
  await open(page);
  const address = page.getByRole("dialog").getByLabel("IP adresi");
  const kept = page.getByText("Yarım kalan bilgiler duruyor.");
  let form = await openForm(page);
  await nameBox(form).fill("Kazan");
  await address.fill("192.0.2.60");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  // Düzenleme yarım kalan formla karışmaz
  form = await edit(page);
  await expect(nameBox(form)).toHaveValue("Yeni pompa PLC");
  await expect(kept).toHaveCount(0);
  await nameBox(form).fill("Başka ad");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  form = await openForm(page);
  await expect(kept).toBeVisible();
  await expect(nameBox(form)).toHaveValue("Kazan");
  await expect(address).toHaveValue("192.0.2.60");
  await form.getByRole("button", { name: "Temizle" }).click();
  await expect(kept).toHaveCount(0);
  await expect(nameBox(form)).toHaveValue("");
  await expect(nameBox(form)).toBeFocused();
  await expect(address).toHaveValue("");

  await nameBox(form).fill("Kazan");
  await address.fill("192.0.2.60");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form).toBeHidden();
  form = await openForm(page);
  await expect(kept).toHaveCount(0);
  await expect(nameBox(form)).toHaveValue("");
});

/** Dönen işlev çağrılana kadar bu isteğin cevabı gelmez. */
async function hold(page: Page, method: string, url: string) {
  let release = () => {};
  const released = new Promise<void>((done) => (release = done));
  await page.route(url, async (route) => {
    if (route.request().method() === method) await released;
    await route.fallback();
  });
  return release;
}
/** "Kazan" kaydedilirken pencere kapatılır. */
async function closeWhileSaving(page: Page) {
  const release = await hold(page, "POST", "**/api/devices");
  const form = await openForm(page);
  await nameBox(form).fill("Kazan");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  return release;
}
const saved = (page: Page) => page.getByRole("link", { name: /Kazan/, includeHidden: true });

test("kayıt sürerken kapatılan form, kaydedilince yarım sayılmaz", async ({ page }) => {
  await open(page);
  const release = await closeWhileSaving(page);
  release();
  await expect(saved(page)).toBeVisible();
  await expect(nameBox(await openForm(page))).toHaveValue("");
});

test("kayıt sürerken yeniden açılan form, kaydedilince boşalır", async ({ page }) => {
  await open(page);
  const release = await closeWhileSaving(page);
  const form = await openForm(page);
  await expect(nameBox(form)).toHaveValue("Kazan");
  await form.getByRole("button", { name: "Temizle" }).focus();
  release();
  await expect(nameBox(form)).toHaveValue("");
  await expect(nameBox(form)).toBeFocused();
  await expect(form.getByText("Yarım kalan bilgiler duruyor.")).toHaveCount(0);
});

test("kayıt sürerken yeniden açılıp değiştirilen form kalır", async ({ page }) => {
  await open(page);
  const release = await closeWhileSaving(page);
  const form = await openForm(page);
  await nameBox(form).fill("İkinci pompa");
  release();
  await expect(saved(page)).toHaveCount(1);
  await expect(nameBox(form)).toHaveValue("İkinci pompa");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(nameBox(await openForm(page))).toHaveValue("İkinci pompa");
});

test("kapalı duran ayardaki hata görünür", async ({ page }) => {
  const message = "Kontrol aralığı 5 ile 86400 saniye arasında olmalı";
  await open(page, { refusal: { detail: "Olmadı", fields: { intervalSeconds: message } } });
  const form = await openForm(page);
  const interval = form.getByLabel("Kontrol aralığı");
  await expect(form.getByText("30 sn'de bir, en çok 3000 ms bekle")).toBeVisible();
  await expect(interval).toBeHidden();
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(interval).toBeFocused();
  await expect(interval).toHaveAccessibleDescription(message);
});

for (const [name, setting] of [
  ["izlenmeyen", { enabled: false }],
  ["yavaş sınırı olan", { latencyWarnMs: 500 }],
] as const) {
  test(`${name} cihazda diğer ayarlar açıktır`, async ({ page }) => {
    await open(page, { device: { ...pump, ...setting } });
    const form = await edit(page);
    await expect(form.getByLabel("Yavaş sınırı")).toBeVisible();
  });
}

test("seçilecek model yoksa kutu yerine sebebi yazar", async ({ page }) => {
  await open(page);
  const form = await openForm(page);
  await expect(form.getByRole("combobox", { name: "Model" })).toBeVisible();
  await form.getByRole("radio", { name: "SNMP v2c" }).click();
  await expect(form.getByRole("combobox")).toHaveCount(0);
  await expect(form.getByText("Bu protokol için model yok.")).toBeVisible();
});

test("seçili model silindiyse kaldırılabilir, odak kaybolmaz", async ({ page }) => {
  const models = [analyzer];
  await open(page, { models });
  let form = await openForm(page);
  const box = form.getByRole("combobox", { name: "Model" });
  await box.click();
  await page.getByRole("option", { name: "Enerji analizörü" }).click();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  models.length = 0; // başka bir ekranda silindi
  form = await openForm(page);
  await box.click();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: "Model yok" }).click();
  await expect(box).toBeFocused();

  await nameBox(form).fill("Kazan");
  const request = page.waitForRequest((sent) => sent.method() === "POST");
  await form.getByRole("button", { name: "Kaydet" }).click();
  expect((await request).postDataJSON()).toMatchObject({ name: "Kazan", modelId: null });
});

test("model listesi gelene kadar yüklendiği yazar", async ({ page }) => {
  await open(page);
  const release = await hold(page, "GET", "**/api/models");
  await page.reload();
  const form = await openForm(page);
  await expect(form.getByText("Modeller yükleniyor.")).toBeVisible();
  release();
  await expect(form.getByRole("combobox", { name: "Model" })).toBeVisible();
});

test("model listesi alınamazsa model yok denmez", async ({ page }) => {
  await open(page, { models: null });
  const form = await openForm(page);
  await expect(form.getByText("Model listesi alınamadı.")).toBeVisible();
  await expect(form.getByText("Bu protokol için model yok.")).toHaveCount(0);
});

for (const [width, height] of [
  [320, 256],
  [844, 390],
]) {
  test(`${width}x${height}: Tab ile gidilen her kutu ekrandadır`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const form = await openForm(page);
    await form.getByText("Diğer ayarlar").click();
    await nameBox(form).focus();
    const seen: string[] = [];
    do {
      await page.keyboard.press("Tab");
      const { label, inside } = await page.evaluate(() => {
        const box = document.activeElement!;
        const { top, bottom, left, right } = box.getBoundingClientRect();
        const label = document.getElementById(box.getAttribute("aria-labelledby") ?? "");
        return {
          label: (label ?? box).textContent!.trim() || box.getAttribute("aria-label") || "",
          inside: top >= 0 && left >= 0 && bottom <= innerHeight && right <= innerWidth,
        };
      });
      expect(inside, label).toBe(true);
      seen.push(label);
    } while (seen.length < 30 && seen.at(-1) !== "Ad");
    expect(seen).toEqual(
      expect.arrayContaining(["IP adresi", "Slave ID", "Yavaş sınırı (ms)", "Kaydet", "Ad"]),
    );
    expect(await overflow(form)).toBe(0);
  });
}
