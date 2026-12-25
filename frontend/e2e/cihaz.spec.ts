import { expect, test, type Locator, type Page } from "@playwright/test";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const at = (minutesAgo = 0) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const result = (reason: string | null = null, latencyMs = 12, minutesAgo = 0) => ({
  checkedAt: at(minutesAgo),
  reason,
  latencyMs: reason ? null : latencyMs,
  pingReplied: null,
  detail: null,
});
const value = (name: string, unit: string, text: string) => ({
  name,
  unit,
  value: text,
  numeric: true,
  failure: null as string | null,
  detail: null as string | null,
});
const unread = (name: string, failure = "NO_SUCH_POINT", detail = "Modbus hata kodu 2") => ({
  ...value(name, "A", ""),
  value: null,
  failure,
  detail,
});
const VALUES = [
  value("Gerilim L1", "V", "224.1"),
  value("Akım L1", "A", "41.3192"),
  value("Aktif güç", "kW", "27.2"),
  value("Frekans", "Hz", "50.018"),
  value("Tüketim", "kWh", "1360.2"),
];
const plain = {
  id: 1,
  name: "Enerji analizörü",
  target: {
    address: "192.0.2.10",
    protocol: "MODBUS_TCP",
    port: 502,
    unitId: 1,
    community: null,
    timeoutMs: 3000,
  },
  modelId: null as number | null,
  intervalSeconds: 30,
  latencyWarnMs: 500,
  enabled: true,
  state: "OK" as string | null,
  consecutiveFailures: 0,
  last: result() as ReturnType<typeof result> | null,
  lastAnsweredAt: at() as string | null,
  values: null as object[] | null,
  valuesReadAt: null as string | null,
};
const withModel = { ...plain, modelId: 1, values: VALUES as object[], valuesReadAt: at() };
const model = { id: 1, name: "Enerji analizörü", kind: "MODBUS", points: [] };

/** Okuma testinin cevabı. Son otomatik okumadan sonra gelmiştir. */
const reading = (failure: string | null) => ({
  access: { ...result(), checkedAt: at(-1) },
  read: {
    value: failure ? null : "2301",
    type: "UINT16",
    raw: "08FD",
    latencyMs: 9,
    failure,
    detail: null,
  },
});

interface Answers {
  results?: object[];
  /** "Şimdi dene"nin cevabı */
  check?: () => Promise<boolean | void> | void;
  read?: object;
  others?: object[];
  /** Liste alınamıyor */
  lost?: boolean;
}
async function open(page: Page, device: typeof plain, answers: Answers = {}) {
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/devices")
      return answers.lost
        ? route.abort()
        : route.fulfill({ json: [device, ...(answers.others ?? [])] });
    if (pathname === "/api/models") return route.fulfill({ json: [model] });
    if (pathname.endsWith("/results"))
      return route.fulfill({ json: answers.results ?? (device.last ? [device.last] : []) });
    if (pathname === "/api/check") return route.fulfill({ json: result("NO_RESPONSE") });
    if (pathname === "/api/read") return route.fulfill({ json: answers.read });
    if (pathname.endsWith("/check") && (await answers.check?.()) === false) return route.abort();
    return route.fulfill({ json: device });
  });
  await page.goto("/#cihaz-1");
  await expect(page.getByRole("heading", { level: 2, name: device.name })).toBeVisible();
}
const diagnosis = (page: Page) => page.getByRole("region", { name: "Teşhis" });
const values = (page: Page) => page.getByRole("region", { name: "Değerler" });
const readTest = (page: Page) => page.getByRole("region", { name: "Okuma testi" });
const path = (page: Page) => page.getByRole("list", { name: "Bağlantı adımları" });
const actions = (page: Page) => page.locator(".actions");
const box = async (part: Locator) => (await part.boundingBox())!;
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("telefonda beş değerin hepsi ilk ekranda, düğmelerin üstünde görünür", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, withModel);
  await expect(values(page).getByRole("definition")).toHaveText([
    "224,1 V",
    "41,319 A",
    "27,2 kW",
    "50,018 Hz",
    "1.360,2 kWh",
  ]);
  const lastRow = await box(values(page).locator("dl > div").last());
  expect(lastRow.y + lastRow.height).toBeLessThanOrEqual((await box(actions(page))).y);
  await expect(page.getByText("Cihaz cevap veriyor")).toBeHidden();
});

test("uzun birim öbür satırları daraltmaz, birimsiz yazı sağ kenara dayanır", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const mixed = [
    value("Gerilim", "V", "398.2"),
    value("Motor hızı", "devir/dakika", "1480"),
    value("Sayaç", "", "24"),
    { ...value("Yazılım", "", "7.10"), numeric: false },
  ];
  await open(page, { ...withModel, values: mixed });
  await expect(values(page).getByRole("definition")).toHaveText([
    "398,2 V",
    "1.480 devir/dakika",
    "24",
    "7.10",
  ]);
  const edges = await values(page).evaluate((list) => {
    const right = (part: Element) => part.getBoundingClientRect().right;
    const rows = [...list.querySelectorAll("dl > div")];
    return rows.map((row) => ({
      number: Math.round(right(row) - right(row.querySelector(".reading")!)),
      height: row.getBoundingClientRect().height,
    }));
  });
  const [voltage, speed, counter, version] = edges;
  expect(voltage.number).toBeLessThan(60);
  expect(counter.number).toBe(voltage.number);
  expect(version.number).toBe(0);
  expect(speed.height).toBe(voltage.height); // tek satır
});

for (const width of [320, 360, 700, 860, 1024, 1366, 1920]) {
  test(`cihaz sayfası ${width} pikselde yana taşmaz`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const tag = "KAZAN_DAIRESI_GIDIS_SUYU_SICAKLIGI_ORTALAMASI_1";
    const failing = [value(tag, "V", "224.1"), unread(tag), unread(`${tag}2`)];
    await open(page, { ...withModel, values: failing });
    await expect(diagnosis(page)).toContainText("2 değer okunamıyor");
    expect(await overflow(page)).toBe(0);
    expect(
      await page.getByRole("main").evaluate((pane) => pane.scrollWidth - pane.clientWidth),
    ).toBe(0);
    const { right, bottom } = await actions(page).evaluate((bar) => {
      const buttons = [...bar.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
      return {
        right: Math.max(...buttons.map((b) => b.right)),
        bottom: Math.max(...buttons.map((b) => b.bottom)),
      };
    });
    expect(right).toBeLessThanOrEqual(width);
    expect(bottom).toBeLessThanOrEqual(740);
  });
}

test("okunamayan değerlerin sebebi teşhiste yazar, son durak sarıdır", async ({ page }) => {
  const failing = [
    VALUES[0],
    unread("Akım L1"),
    unread("Aktif güç", "NOT_ASKED", "Okuma 20 saniyeyi geçti"),
    VALUES[3],
  ];
  const device = { ...withModel, values: failing };
  await open(page, device);
  await expect(diagnosis(page).getByRole("heading")).toHaveText("2 değer okunamıyor");
  await expect(diagnosis(page)).toContainText("Akım L1: Cihaz bu adresi tanımadığını bildirdi");
  await expect(diagnosis(page).getByRole("listitem")).toHaveCount(4);
  await expect(diagnosis(page)).toContainText("Modbus hata kodu 2");
  await expect(diagnosis(page)).toContainText("Aktif güç sorulmadı: Okuma 20 saniyeyi geçti");
  await expect(path(page)).toHaveText(/Değer okuma\s*2\/4 okundu\s*$/);
  await expect(page.locator(".light-warn")).toHaveCount(1);
  await expect(page.locator(".drop")).toHaveCount(1); // iki sütuna birden inen tek çizgi
  await expect(page.locator(".drop-warn")).toHaveCount(1);
  await expect(page.getByText("Cihaz cevap veriyor")).toHaveCount(0);

  // Okuma durunca sonrakilerin hiçbiri sorulmaz. Cihaz ayrıca yavaşsa o da yazar.
  const silent = "Üstündeki 2 değere cevap gelmedi";
  device.values = [
    unread("Akım L1", "NO_ANSWER"),
    unread("Akım L2", "NO_ANSWER"),
    unread("Akım L3", "NOT_ASKED", silent),
    unread("Aktif güç", "NOT_ASKED", silent),
  ];
  Object.assign(device, { state: "UYARI", last: result(null, 2400) });
  await expect(diagnosis(page)).toContainText(`Akım L3 ve sonrası sorulmadı: ${silent}`);
  await expect(diagnosis(page)).toContainText("Cevap süresi 2.400 ms. Yavaş sınırı 500 ms.");
  await expect(diagnosis(page).getByRole("heading")).toHaveText("4 değer okunamıyor");

  // Hiçbiri okunamadıysa hat orada kopuktur
  device.values = [unread("Akım L1"), unread("Aktif güç")];
  await expect(path(page)).toHaveText(/Değer okuma\s*Takıldı\s*$/);
  await expect(page.locator(".drop-fail")).toHaveCount(1);
  await expect(page.locator(".drop")).toHaveCount(1);

  // Tek değerin adı başlıkta yazar, altında yinelenmez
  device.values = [VALUES[0], unread("Akım L1")];
  await expect(diagnosis(page).getByRole("heading")).toHaveText("Akım L1: Cihazda bu register yok");
  await expect(diagnosis(page).getByText(/^Cihaz bu adresi tanımadığını/)).toBeVisible();
});

for (const [width, height] of [
  [1366, 768],
  [1440, 900],
]) {
  test(`${width} pikselde okuma testi modelli cihazda solda, modelsizde sağda durur`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const device = { ...withModel };
    await open(page, device);
    const right = await box(values(page));
    const left = await box(readTest(page));
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    expect((await box(readTest(page).getByRole("button"))).width).toBeGreaterThanOrEqual(160);

    // Model gidip gelince form aynı kalır: yazılan da odak da durur
    const address = readTest(page).getByLabel("Register adresi");
    await address.fill("107");
    Object.assign(device, { modelId: null, values: null });
    await expect(values(page)).toHaveCount(0);
    expect((await box(readTest(page))).x).toBe(right.x);
    await expect(address).toBeFocused();
    Object.assign(device, { modelId: 1, values: VALUES });
    await expect(values(page)).toBeVisible();
    await expect(address).toHaveValue("107");
    await expect(address).toBeFocused();
  });
}

test("okuma testinin hatası hatta görünür ama değerlere çizgi inmez", async ({ page }) => {
  const device = { ...withModel };
  await open(page, device, { read: reading("NO_SUCH_POINT") });
  await expect(page.locator(".drop")).toHaveCount(2);
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  await expect(path(page)).toHaveText(/Değer okuma\s*Takıldı\s*$/);
  await expect(page.locator(".drop")).toHaveCount(1);
  await expect(page.locator(".drop-good")).toHaveCount(1); // cihaz cevap veriyor

  device.valuesReadAt = at(-2);
  await expect(path(page)).toHaveText(/Değer okuma\s*Okundu\s*$/);
  await expect(page.locator(".drop")).toHaveCount(2);
});

test("yavaş cihaz başlıkta ve geçmişte görünür", async ({ page }) => {
  const latencies = [400, 812, 500, 501, 700];
  const results = [
    ...latencies.map((ms, i) => result(null, ms, i)),
    result("NO_RESPONSE", 0, latencies.length),
  ];
  const slow = { ...withModel, state: "UYARI", last: result(null, 812) };
  await open(page, slow, { results });
  await expect(diagnosis(page).getByRole("heading")).toHaveText("Cihaz yavaş cevap veriyor");
  await expect(diagnosis(page)).toContainText("Cevap süresi 812 ms. Yavaş sınırı 500 ms.");
  await expect(page.locator(".bar-slow")).toHaveCount(3);
  await expect(page.locator(".bar-down")).toHaveCount(1);
  await expect(page.getByText("Son 6 kontrolden 1 tanesi başarısız, 3 tanesi yavaş")).toBeVisible();
});

test("üst üste basılan Şimdi dene cihaza tek soru yollar", async ({ page }) => {
  let asked = 0;
  await open(page, withModel, {
    check: async () => {
      asked++;
      await new Promise((done) => setTimeout(done, 3000));
    },
  });
  const button = actions(page).locator("button").first();
  const { width } = await box(button);
  await button.focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
  await expect(button).toHaveText("Deneniyor");
  await expect(page.getByRole("status").filter({ hasText: "Deneniyor" })).toHaveCount(1);
  expect((await box(button)).width).toBe(width);
  await expect(button).toHaveText("Şimdi dene");
  await expect(button).toBeFocused();
  expect(asked).toBe(1);
});

test("denemenin hatası kapatılana kadar durur, yeni deneme kaldırır", async ({ page }) => {
  let works = false;
  await page.clock.install();
  await open(page, withModel, { check: async () => works });
  const button = page.getByRole("button", { name: "Şimdi dene" });
  await button.click();
  const error = page.getByText("Enerji analizörü: Sunucuya ulaşılamadı", { exact: true });
  await expect(error).toBeVisible();
  await page.clock.runFor(20_000);
  await expect(error).toBeVisible();
  works = true;
  await button.click();
  await expect(error).toHaveCount(0);
});

test("denemenin hatası başka cihazın sayfasında kalmaz", async ({ page }) => {
  let answer = () => {};
  const waiting = () => new Promise<boolean>((done) => (answer = () => done(false)));
  let slow = false;
  await page.clock.install();
  const other = { ...plain, id: 2, name: "Kazan analizörü" };
  await open(page, plain, { check: async () => slow && waiting(), others: [other] });
  const error = page.getByText("Enerji analizörü: Sunucuya ulaşılamadı", { exact: true });
  const show = async ({ id, name }: typeof plain) => {
    await page.goto(`/#cihaz-${id}`);
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  };
  await page.getByRole("button", { name: "Şimdi dene" }).click();
  await expect(error).toBeVisible();
  await show(other);
  await expect(error).toHaveCount(0);

  // Sayfadan çıktıktan sonra gelen hata cihazın adını söyler ve kendiliğinden gider
  slow = true;
  await show(plain);
  await page.getByRole("button", { name: "Şimdi dene" }).click();
  await expect(page.getByRole("button", { name: "Deneniyor" })).toBeVisible();
  await show(other);
  answer();
  await expect(error).toBeVisible();
  await page.clock.runFor(7000);
  await expect(error).toHaveCount(0);
});

test("liste yenilenemezse eski sonuç yeniymiş gibi okunmaz", async ({ page }) => {
  const answers: Answers = { check: () => void (answers.lost = true) };
  await open(page, withModel, answers);
  const said = page.locator(".line > [role=status]");
  const button = page.getByRole("button", { name: "Şimdi dene" });
  await button.click();
  await expect(page.getByText("Sunucuya ulaşılamıyor").first()).toBeVisible();
  await expect(button).toBeEnabled();
  await expect(said).toHaveText("");
  await expect(page.locator(".attempt")).toHaveCount(0);
});

test("telefonda denemenin sonucu düğmelerin üstünde yazar", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const refused = { state: "ERISILEMEZ", consecutiveFailures: 5, last: result("REFUSED", 0, 1) };
  const device = { ...withModel, ...refused, target: { ...plain.target, port: 5099 } };
  await open(page, device, {
    results: Array.from({ length: 30 }, (_, i) => result("REFUSED", 0, i)),
    check: () => void (device.last = { ...device.last, checkedAt: at() }),
  });
  await page.locator(".strip").scrollIntoViewIfNeeded();
  const button = page.getByRole("button", { name: "Şimdi dene" });
  await expect(button).toBeInViewport({ ratio: 1 });
  await button.click();
  const line = page.getByText(/^\d\d:\d\d:\d\d denendi, yine Port 5099 adımında takıldı$/);
  await expect(line).toBeInViewport({ ratio: 1 });
  await expect(line).toBeHidden({ timeout: 15_000 });

  Object.assign(device, { state: "DUZELDI", consecutiveFailures: 0, last: result(null, 12, 1) });
  await expect(page.locator(".mark").filter({ hasText: "Çalışıyor" }).last()).toBeVisible();
  await button.click();
  await expect(page.getByText(/^\d\d:\d\d:\d\d denendi, cihaz cevap verdi$/)).toBeVisible();
});

test("telefonda klavyeyle gidilen kutu düğmelerin altında kalmaz", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, withModel, { read: reading(null) });
  const bar = (await box(actions(page))).y;
  await values(page).getByRole("button", { name: "Modeli düzenle" }).focus();
  for (const label of ["Slave ID", "Register adresi"]) {
    await page.keyboard.press("Tab");
    const input = readTest(page).getByLabel(label);
    await expect(input).toBeFocused();
    const { y, height } = await box(input);
    expect(y + height).toBeLessThanOrEqual(bar);
  }
  await page.keyboard.press("Enter");
  const last = readTest(page).getByText(/^UINT16, ham değer/);
  await expect(last).toBeVisible();
  const { y, height } = await box(last);
  expect(y + height).toBeLessThanOrEqual(bar);
});

test("telefonda ayar araması yeni kontrolde sürer, cihaz düzelince odak kaybolmaz", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const broken = { state: "ERISILEMEZ", consecutiveFailures: 5, last: result("NO_RESPONSE", 0, 1) };
  const device = { ...withModel, ...broken };
  await open(page, device);
  await page.getByRole("button", { name: "Doğru ayarı ara" }).click();
  const stop = page.getByRole("button", { name: "Durdur" });
  await expect(stop).toBeFocused();
  const checked = await page.locator(".facts").innerText();
  device.last = result("NO_RESPONSE");
  await expect(page.locator(".facts")).not.toHaveText(checked, { useInnerText: true });
  await expect(stop).toBeFocused();

  Object.assign(device, { state: "DUZELDI", consecutiveFailures: 0, last: result() });
  await expect(stop).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
});

test("izlenmeyen cihazda ne yapılacağı düğmenin adıyla yazar, eski kontrolün günü görünür", async ({
  page,
}) => {
  const device = { ...plain, enabled: false, state: null, last: null as typeof plain.last };
  await open(page, device);
  await expect(diagnosis(page)).toHaveText(
    "Bu cihaz izlenmiyor. Düzenle'ye bas, Düzenli olarak izle'yi aç.",
  );
  await expect(page.getByRole("button", { name: "cihazını düzenle" })).toHaveText("Düzenle");
  device.last = result(null, 12, 3 * 24 * 60);
  await expect(page.locator(".facts")).toContainText(/Son kontrol\s*\d+ \p{L}+ \d\d:\d\d/u);
});

for (const [width, height] of [
  [1366, 768],
  [1366, 650],
  [360, 740],
])
  test(`${width}x${height}: teşhis uzayınca yazılan kutu yerinden oynamaz`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const device = { ...withModel };
    await open(page, device);
    const input = readTest(page).getByLabel("Register adresi");
    await input.click();
    const { y: before } = await box(input);
    const moved = async () => Math.abs((await box(input)).y - before);
    Object.assign(device, { state: "OK", consecutiveFailures: 1, last: result("NO_RESPONSE") });
    await expect(page.getByText("Port açık ama Modbus cevap vermiyor").last()).toBeVisible();
    expect(await moved()).toBeLessThan(2);
    Object.assign(device, { consecutiveFailures: 0, last: result() });
    await expect(page.getByText("Port açık ama Modbus cevap vermiyor")).toHaveCount(0);
    expect(await moved()).toBeLessThan(2);
  });

for (const [width, height] of [
  [1366, 768],
  [360, 740],
])
  test(`${width} pikselde başka yere bakılırken cihaz bozulursa sayfa kaymaz`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const device = { ...withModel };
    await open(page, device, { read: reading(null) });
    const button = readTest(page).getByRole("button", { name: "Değeri oku" });
    await button.click();
    await expect(readTest(page).getByText("Değer okundu")).toBeVisible();
    await expect(button).toBeFocused();
    const name = page.getByRole("heading", { level: 2, name: device.name });
    await name.scrollIntoViewIfNeeded();
    await page.mouse.move(width - 40, height / 2);
    await page.mouse.wheel(0, -2000);
    await expect(name).toBeInViewport({ ratio: 1 });
    Object.assign(device, { consecutiveFailures: 1, last: result("NO_RESPONSE") });
    const problem = page.getByRole("heading", { name: "Port açık ama Modbus cevap vermiyor" });
    await expect(problem).toBeInViewport({ ratio: 1 });
    await expect(name).toBeInViewport({ ratio: 1 });
  });

test("telefonda geri dönerken gidilen kutu üstteki şeridin altında kalmaz", async ({ page }) => {
  await page.setViewportSize({ width: 683, height: 384 });
  await open(page, plain);
  await readTest(page).getByRole("button", { name: "Değeri oku" }).focus();
  const bar = await box(page.locator(".backbar"));
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Shift+Tab");
    const { y } = await box(page.locator(":focus"));
    expect(y).toBeGreaterThanOrEqual(bar.y + bar.height);
  }
});

test("telefonda uzun okuma sonucunun altına yazılan hata ekrana gelir", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const broken = { state: "ERISILEMEZ", consecutiveFailures: 5, last: result("NO_RESPONSE") };
  await open(page, { ...plain, ...broken }, { read: reading("NO_SUCH_POINT") });
  await page.route("**/api/devices/1", (route) => route.abort());
  await readTest(page).getByLabel("Slave ID").fill("17");
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  const offer = readTest(page).getByRole("button", { name: "Slave ID'yi 17 yap" });
  await expect(offer).toBeVisible();
  await offer.evaluate((button) => button.scrollIntoView({ block: "end" }));
  await offer.click();
  const problem = readTest(page).getByText("Sunucuya ulaşılamadı");
  await expect(problem).toBeInViewport({ ratio: 1 });
  const { y, height } = await box(problem);
  expect(y + height).toBeLessThanOrEqual((await box(actions(page))).y);
  await expect(offer).toBeInViewport({ ratio: 1 });
});

test("bulunan ayar kaydedilemezse hata düğmenin yanında yazar", async ({ page }) => {
  await page.setViewportSize({ width: 683, height: 384 });
  const last = result("NO_RESPONSE");
  const device = { ...plain, state: "ERISILEMEZ", consecutiveFailures: 5, last };
  await open(page, device);
  let saves = false;
  await page.route("**/api/check", (route) => {
    const { unitId } = route.request().postDataJSON();
    return route.fulfill({ json: result(unitId === 2 ? null : "NO_RESPONSE") });
  });
  await page.route("**/api/devices/1", (route) => (saves ? route.fallback() : route.abort()));
  const finder = page.getByRole("region", { name: "Doğru ayarı bulma" });
  await finder.getByRole("button", { name: "Doğru ayarı ara" }).click();
  const offer = finder.getByRole("button", { name: "Slave ID'yi 2 yap" });
  await expect(offer).toBeVisible({ timeout: 40_000 });
  const problem = finder.getByRole("alert");
  await offer.click();
  await expect(problem).toHaveText("Sunucuya ulaşılamadı");
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(offer).toBeInViewport({ ratio: 1 });
  saves = true;
  await offer.click();
  await expect(problem).toHaveCount(0);

  // Cihaz düzelip yeniden bozulursa eski hata geri gelmez
  saves = false;
  await offer.click();
  await expect(problem).toBeVisible();
  Object.assign(device, { state: "OK", consecutiveFailures: 0, last: result() });
  await expect(finder).toHaveCount(0);
  Object.assign(device, { consecutiveFailures: 1, last });
  await expect(finder.getByRole("button", { name: "Doğru ayarı ara" })).toBeVisible();
  await expect(problem).toHaveCount(0);
});
