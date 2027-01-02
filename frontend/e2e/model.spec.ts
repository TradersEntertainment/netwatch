import { expect, test, type Page } from "@playwright/test";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const checkedAt = "2026-12-24T10:00:00Z";
const good = { checkedAt, reason: null, latencyMs: 4, pingReplied: true, detail: null };
const silent = { ...good, reason: "NO_RESPONSE", latencyMs: null };
const target = {
  address: "192.0.2.50",
  protocol: "MODBUS_TCP",
  port: 502,
  unitId: 1,
  community: null as string | null,
  timeoutMs: 3000,
};
const analyzer = {
  id: 1,
  name: "Kazan analizörü",
  target,
  modelId: null as number | null,
  intervalSeconds: 30,
  latencyWarnMs: 500 as number | null,
  enabled: true,
  state: "OK" as string | null,
  consecutiveFailures: 0,
  last: good as object | null,
  lastAnsweredAt: null as string | null,
  values: null as object[] | null,
  valuesReadAt: null as string | null,
};
const broken = { ...analyzer, state: "ERISILEMEZ", consecutiveFailures: 4, last: silent };

const point = (name: string, registerAddress: number, registerType = "INPUT_REGISTER") => ({
  name,
  unit: "V",
  scale: 1,
  offset: 0,
  modbus: { registerType, registerAddress, format: "FLOAT32", order: "ABCD" },
});
const five = {
  id: 7,
  name: "Enerji analizörü modeli",
  kind: "MODBUS",
  points: ["Gerilim L1", "Akım L1", "Aktif güç", "Frekans", "Tüketim"].map((name, i) =>
    point(name, i * 6),
  ),
};

/** Kayıtları tutan sunucu. Değiştiren istekler writes içinde sırayla durur. */
async function serve(
  page: Page,
  {
    devices = [analyzer],
    models = [],
  }: { devices?: (typeof analyzer)[]; models?: (typeof five)[] },
) {
  const server = {
    devices,
    models,
    writes: [] as { call: string; body: object }[],
    /** Bu isteğin cevabı bekletilir */
    hold: {} as Record<string, Promise<void> | undefined>,
    readFails: false,
    changeFails: false,
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const call = `${request.method()} ${new URL(request.url()).pathname.replace("/api", "")}`;
    const { models } = server; // bekletilen cevap sorulduğu andaki listedir
    if (request.method() !== "GET" && call !== "POST /read")
      server.writes.push({ call, body: request.postDataJSON() });
    await server.hold[call];
    if (call === "GET /devices") return route.fulfill({ json: server.devices });
    if (call === "GET /models") return route.fulfill({ json: models });
    if (call.endsWith("/results")) return route.fulfill({ json: [silent] });
    const body = request.postDataJSON();
    if (call === "POST /read") {
      if (server.readFails) return route.abort();
      const read = {
        value: body.snmp ? "sanal cihaz" : "2241",
        type: body.snmp ? "OctetString" : "UINT16",
        raw: null,
        latencyMs: 11,
        failure: null,
        detail: null,
      };
      return route.fulfill({ json: { access: good, read, computed: null } });
    }
    if (call === "POST /models") {
      server.models = [...server.models, { ...body, id: 8 }];
      return route.fulfill({ json: server.models.at(-1) });
    }
    if (call === "PUT /models/7") {
      server.models = server.models.map((one) => (one.id === 7 ? { ...body, id: 7 } : one));
      return route.fulfill({ json: { ...body, id: 7 } });
    }
    if (call.startsWith("PUT /devices/")) {
      if (server.changeFails) return route.abort();
      const id = Number(call.split("/").at(-1));
      const device = { ...server.devices.find((one) => one.id === id)!, ...body };
      Object.assign(device, { last: good, state: "OK", consecutiveFailures: 0 });
      server.devices = server.devices.map((one) => (one.id === id ? device : one));
      return route.fulfill({ json: device });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("/#cihaz-1");
  await expect(page.getByRole("heading", { name: "Okuma testi" })).toBeVisible();
  return server;
}
/** Bu isteğin cevabı, dönen işlev çağrılana kadar bekler. */
function holdBack(server: Awaited<ReturnType<typeof serve>>, call: string) {
  let answer = () => {};
  server.hold[call] = new Promise((done) => (answer = done));
  return () => answer();
}
const readTest = (page: Page) => page.getByRole("region", { name: "Okuma testi" });
const dialog = (page: Page) => page.getByRole("dialog");
async function read(page: Page, unitId?: string) {
  if (unitId) await readTest(page).getByLabel("Slave ID").fill(unitId);
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  await expect(readTest(page).getByText("Değer okundu")).toBeVisible();
}
/** Uzun yazısı kutusuna sığmayan seçimler */
const cutChoices = (page: Page) =>
  dialog(page)
    .locator(".p-dropdown-label")
    .evaluateAll((labels) =>
      labels.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent),
    );
const overflow = (page: Page, selector: string) =>
  page.locator(selector).evaluate((box) => box.scrollWidth - box.clientWidth);

test("susan cihaza başka Slave ID cevap verince kayda geçirilir", async ({ page }) => {
  const server = await serve(page, { devices: [broken] });
  await read(page, "17");
  const test = readTest(page);
  await expect(test).toContainText("Cihaz Slave ID 17 ile cevap verdi. Kayıtlı olan 1.");
  await expect(test).toContainText("etiketinden ya da belgesinden kontrol et");
  // Okunan değer kayıtlı ayara ait değil, modele yazılmaz
  await expect(test.getByRole("button", { name: "Bunu her kontrolde oku" })).toHaveCount(0);
  expect(server.writes).toEqual([]); // düğmeye basılmadan ayar değişmez

  await test.getByRole("button", { name: "Slave ID'yi 17 yap" }).click();
  await expect(page.getByText("Ayar değişti: port 502, Slave ID 17")).toBeVisible();
  const { name, modelId, intervalSeconds, latencyWarnMs, enabled } = broken;
  const body = {
    name,
    target: { ...target, unitId: 17 },
    modelId,
    intervalSeconds,
    latencyWarnMs,
    enabled,
  };
  expect(server.writes).toEqual([{ call: "PUT /devices/1", body }]);
  await expect(page.locator('a[href="#cihaz-1"]')).toContainText("Çalışıyor");
  await expect(test.getByRole("button", { name: /yap$/ })).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
});

test("çalışan cihazda Slave ID değiştirmek önerilmez", async ({ page }) => {
  await serve(page, {});
  await expect(readTest(page)).toContainText("Cihazın modeli yok");
  await read(page, "17");
  await expect(readTest(page).getByRole("button")).toHaveText(["Değeri oku"]);
  // Neden kaydedilemediği de yazar
  await expect(readTest(page)).toContainText(
    "Bu değer Slave ID 17 ile okundu, kayıtlı olan 1. Bu cihazın modeline eklenmez.",
  );
});

test("denenen ayarı başka kayıt kullanıyorsa adı yazar, uzun ad taşmaz", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const name = "ENERJI_ANALIZORU_KAZAN_DAIRESI_GIDIS_SUYU_1";
  const other = { ...analyzer, id: 2, name, target: { ...target, unitId: 17 } };
  await serve(page, { devices: [broken, other] });
  await read(page, "17");
  await expect(readTest(page)).toContainText(`Bu ayarı ${name} kullanıyor.`);
  expect(await overflow(page, "html")).toBe(0);
  expect(await overflow(page, "main")).toBe(0);
});

test("okunan değer üç tıklamayla modele dönüşür", async ({ page }) => {
  const server = await serve(page, {});
  await readTest(page).getByLabel("Register adresi").fill("108");
  await read(page);
  await readTest(page).getByRole("button", { name: "Bunu her kontrolde oku" }).click();

  const form = dialog(page);
  const name = form.getByLabel("Ad", { exact: true });
  await expect(name).toBeFocused();
  await expect(form.getByLabel("Modelin adı")).toHaveValue("Kazan analizörü");
  await expect(form.getByLabel("Adres")).toHaveValue("108");
  await name.pressSequentially("Gerilim");
  await form.getByRole("button", { name: "Kaydet" }).click();

  await expect(form).toBeHidden();
  await expect(page.getByRole("heading", { name: "Değerler" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  const modbus = {
    registerType: "HOLDING_REGISTER",
    registerAddress: 108,
    format: "UINT16",
    order: null,
  };
  expect(server.writes.map(({ call }) => call)).toEqual(["POST /models", "PUT /devices/1"]);
  expect(server.writes[0].body).toEqual({
    name: "Kazan analizörü",
    kind: "MODBUS",
    points: [{ name: "Gerilim", unit: null, scale: null, offset: null, modbus }],
  });
  expect(server.writes[1].body).toMatchObject({ modelId: 8, target, latencyWarnMs: 500 });
});

test("model kaydolup cihaza yazılamazsa ne yapılacağı söylenir", async ({ page }) => {
  const server = await serve(page, {});
  server.changeFails = true;
  await read(page);
  const keep = readTest(page).getByRole("button", { name: "Bunu her kontrolde oku" });
  await keep.click();
  await dialog(page).getByLabel("Ad", { exact: true }).fill("Gerilim");
  await dialog(page).getByRole("button", { name: "Kaydet" }).click();
  const advice = readTest(page).getByText("Düzenle'ye bas, modeli seç.");
  await expect(advice).toBeInViewport({ ratio: 1 });
  await expect(dialog(page)).toBeHidden();
  await expect(keep).toBeFocused();

  // Söylenen yapılınca öğüt de kalkar
  server.devices = [{ ...analyzer, modelId: 8, values: [], valuesReadAt: checkedAt }];
  await expect(advice).toHaveCount(0);
});

for (const [width, height] of [
  [1366, 768],
  [360, 740],
  [683, 384],
])
  test(`${width} pikselde hata görünür, bildirimle birlikte basılacak düğmeyi örtmez`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const server = await serve(page, { devices: [broken] });
    server.readFails = true;
    const button = readTest(page).getByRole("button", { name: "Değeri oku" });
    await button.click();
    await expect(readTest(page).getByText("Sunucuya ulaşılamadı")).toBeInViewport({ ratio: 1 });
    // Playwright üstü örtülü düğmeye basamaz, bekler
    await button.click({ timeout: 3000 });
    server.readFails = false;
    await read(page, "17");

    server.changeFails = true;
    const offer = readTest(page).getByRole("button", { name: "Slave ID'yi 17 yap" });
    await offer.click();
    await expect(readTest(page).getByText("Sunucuya ulaşılamadı")).toBeInViewport({ ratio: 1 });
    server.changeFails = false;
    await offer.click({ timeout: 3000 });
    await expect(page.getByText("Ayar değişti: port 502, Slave ID 17")).toBeVisible();
    await read(page); // yeni okuma eski bildirimi kaldırır
    await expect(page.getByText("Ayar değişti: port 502, Slave ID 17")).toHaveCount(0);
    await readTest(page)
      .getByRole("button", { name: "Bunu her kontrolde oku" })
      .click({ timeout: 3000 });
  });

for (const leaves of [false, true]) {
  const how = leaves ? "cihazdan çıkılsa" : "pencere kapansa";
  test(`kaydedilirken ${how} da okunan değer cihazın modeli olur`, async ({ page }) => {
    const server = await serve(page, {
      devices: [analyzer, { ...analyzer, id: 2, name: "Pompa" }],
    });
    const answer = holdBack(server, "POST /models");
    await read(page);
    await readTest(page).getByRole("button", { name: "Bunu her kontrolde oku" }).click();
    await dialog(page).getByLabel("Ad", { exact: true }).fill("Gerilim");
    await dialog(page).getByRole("button", { name: "Kaydet" }).click();
    if (leaves) await page.evaluate(() => (location.hash = "#cihaz-2"));
    else await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    answer();
    await expect
      .poll(() => server.writes.map(({ call }) => call))
      .toEqual(["POST /models", "PUT /devices/1"]);
    expect(server.writes[1].body).toMatchObject({ name: analyzer.name, modelId: 8 });
    if (leaves)
      await expect(readTest(page)).toContainText("Cihazın modeli yok"); // Pompa'nın
    else await expect(page.getByRole("heading", { name: "Değerler" })).toBeVisible();
    await expect(page.getByRole("main")).toBeFocused();
  });
}

test("SNMP'de okunan OID modele yazılır", async ({ page }) => {
  const snmp = { ...target, protocol: "SNMP_V2C", port: 161, community: "public" };
  await serve(page, { devices: [{ ...analyzer, target: { ...snmp, unitId: null! } }] });
  await read(page);
  await readTest(page).getByRole("button", { name: "Bunu her kontrolde oku" }).click();
  await expect(dialog(page).getByRole("radio", { name: "SNMP" })).toBeChecked();
  await expect(dialog(page).getByRole("radio", { name: "Modbus" })).toBeDisabled(); // cihaz SNMP
  const oid = dialog(page).getByLabel("OID");
  await expect(oid).toHaveValue("1.3.6.1.2.1.1.1.0");
  await expect(oid).toHaveAttribute("autocapitalize", "none");
});

test("okurken düğme bunu söyler, hata yeniden denenene kadar yanında durur", async ({ page }) => {
  await page.clock.install();
  const server = await serve(page, {});
  const answer = holdBack(server, "POST /read");
  server.readFails = true;
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  await expect(readTest(page).getByRole("button", { name: "Okunuyor" })).toBeFocused();
  await expect(readTest(page).locator("[aria-live]")).toHaveText("Okunuyor");
  answer();
  const problem = readTest(page).getByText("Sunucuya ulaşılamadı");
  await expect(problem).toBeVisible();
  await page.clock.runFor(30_000);
  await expect(problem).toBeVisible();

  server.readFails = false;
  await read(page);
  await expect(problem).toHaveCount(0); // yeni deneme eskisini kaldırır
});

test("okuma hatası başka cihazın sayfasında durmaz", async ({ page }) => {
  const server = await serve(page, { devices: [analyzer, { ...analyzer, id: 2, name: "Pompa" }] });
  server.readFails = true;
  const problem = page.getByText("Sunucuya ulaşılamadı");
  const go = async (id: number, name: string) => {
    await page.evaluate((hash) => (location.hash = hash), `#cihaz-${id}`);
    await expect(page.getByRole("heading", { name })).toBeVisible();
  };
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  await expect(problem).toBeVisible();
  await go(2, "Pompa");
  await expect(problem).toHaveCount(0);

  // Okuma sürerken çıkılırsa hatası da gelmez
  const answer = holdBack(server, "POST /read");
  await readTest(page).getByRole("button", { name: "Değeri oku" }).click();
  await go(1, analyzer.name);
  const failed = page.waitForEvent("requestfailed");
  answer();
  await failed;
  await page.waitForTimeout(300);
  await expect(problem).toHaveCount(0);
});

const withModel = { ...analyzer, modelId: 7 };
const edit = (page: Page) => page.getByRole("button", { name: "Modeli düzenle" }).click();

for (const [width, height] of [
  [1024, 768],
  [1440, 900],
]) {
  test(`${width} pikselde beş değer kaydırmadan görünür`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const points = [point("Çalışıyor", 3, "COIL"), ...five.points.slice(1)];
    points[1].modbus.format = "INT32"; // en uzun veri tipi adı
    await serve(page, { devices: [withModel], models: [{ ...five, points }] });
    await edit(page);
    const form = dialog(page);
    await expect(form.getByRole("group")).toHaveCount(6); // beş değer ve protokol
    const content = page.locator(".p-dialog-content");
    expect(await content.evaluate((box) => box.scrollHeight - box.clientHeight)).toBe(0);
    expect(await overflow(page, ".p-dialog-content")).toBe(0);
    expect(await cutChoices(page)).toEqual([]);
    // Kutu adları tek satırda görünür, ilk değer bit olsa da hiçbiri eksik değildir
    for (const label of [
      "Ad",
      "Birim",
      "Çarpan",
      "Ekle",
      "Register tipi",
      "Adres",
      "Veri tipi",
      "Register sırası",
    ])
      await expect(form.getByText(label, { exact: true }).first()).toBeInViewport();

    const third = form.getByRole("group", { name: "3. değer: Aktif güç" });
    await third.getByLabel("Çarpan").fill("on");
    await form.getByRole("button", { name: "Kaydet" }).click();
    await expect(third.getByLabel("Çarpan")).toBeFocused();
    const box = (await third.getByLabel("Çarpan").boundingBox())!;
    const error = (await third.getByText("Sayı yaz, örneğin 0,1 ya da 10").boundingBox())!;
    expect(error.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(error.x).toBeCloseTo(box.x, 0);
    expect(error.width).toBeLessThanOrEqual(box.width + 1);
  });
}

for (const width of [320, 360, 390]) {
  test(`${width} pikselde adres ve veri tipi yan yana durur, taşma olmaz`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const tag = "KAZAN_DAIRESI_GIDIS_SUYU_SICAKLIGI_ORTALAMASI_1";
    const points = [...five.points, point(tag, 30)];
    points[0] = { ...points[0], modbus: { ...points[0].modbus, format: "UINT32" } };
    await serve(page, { devices: [withModel], models: [{ ...five, points }] });
    await edit(page);
    const last = dialog(page).getByRole("group", { name: `6. değer: ${tag}` });
    const top = async (name: string) =>
      (await last.getByText(name, { exact: true }).boundingBox())!.y;
    await last.scrollIntoViewIfNeeded();
    expect(await top("Adres")).toBe(await top("Veri tipi"));
    expect(await top("Register tipi")).toBeLessThan(await top("Adres"));
    if (width >= 360) expect(await cutChoices(page)).toEqual([]);
    expect(await overflow(page, ".p-dialog-content")).toBe(0);
    expect(await overflow(page, "html")).toBe(0);
  });
}

test("register sırası yalnızca 32 bitlik değerde sorulur, eksi ekleme kaydedilir", async ({
  page,
}) => {
  const server = await serve(page, { devices: [withModel], models: [five] });
  await edit(page);
  const first = dialog(page).getByRole("group", { name: "1. değer: Gerilim L1" });
  const order = first.getByRole("combobox", { name: "Register sırası" });
  const choose = async (label: string, option: string) => {
    await first.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  await expect(order).toHaveText("ABCD");
  await choose("Veri tipi", "INT16, eksi olabilir");
  await expect(order).toHaveCount(0);
  await choose("Veri tipi", "INT32, eksi olabilir");
  await choose("Register tipi", "Coil");
  await expect(order).toHaveCount(0);
  await choose("Register tipi", "Input register");
  await choose("Register sırası", "DCBA");
  await first.getByLabel("Ekle").fill("eksi");
  await dialog(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(first.getByLabel("Ekle")).toBeFocused();
  await expect(first.getByText("Sayı yaz, örneğin 0,1 ya da 10")).toBeVisible();
  await first.getByLabel("Ekle").fill("-2,5");
  await dialog(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(dialog(page)).toBeHidden();
  const { points } = server.writes[0].body as typeof five;
  expect(points[0]).toMatchObject({ offset: -2.5, modbus: { format: "INT32", order: "DCBA" } });
  expect(points[1]).toMatchObject({ offset: null, modbus: { order: "ABCD" } });
});

test("kaydedilmeden kapanan model formu yazılanı saklar", async ({ page }) => {
  const used = [withModel, { ...withModel, id: 2, name: "İkinci analizör" }];
  await serve(page, { devices: used, models: [five] });
  const form = dialog(page);
  const name = form.getByLabel("Modelin adı");
  const left = form.getByText("Yarım kalan bilgiler duruyor.");

  // Dokunulmadan kapanan form bir şey saklamaz, odak düğmesine döner
  await edit(page);
  await expect(form).toContainText(
    "Bu modeli 2 cihaz kullanıyor. Değişiklik hepsinde geçerli olur, protokol değiştirilemez.",
  );
  await expect(name).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(page.getByRole("button", { name: "Modeli düzenle" })).toBeFocused();

  await edit(page);
  await expect(left).toHaveCount(0);
  await name.fill("Yeni ad");
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  // Yeni modelin yarım kalanı ayrı durur
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  await form.getByRole("button", { name: "Model ekle" }).click();
  await expect(left).toHaveCount(0);
  await expect(name).toHaveValue("");
  await form.getByLabel("Çarpan").fill("on"); // sayı olmayan da yazılmıştır
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  await form.getByRole("button", { name: "Model ekle" }).click();
  await expect(left).toBeVisible();
  await expect(form.getByLabel("Çarpan")).toHaveValue("on");
  await form.getByRole("button", { name: "Vazgeç" }).click();
  await form.getByRole("button", { name: "Model ekle" }).click();
  await expect(left).toHaveCount(0);
  await expect(form.getByLabel("Çarpan")).toHaveValue("");

  // Yazılanı geri silmek de dokunulmamış saymaya yeter
  const reopen = async () => {
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
    await form.getByRole("button", { name: "Model ekle" }).click();
  };
  await name.fill("A");
  await reopen();
  await expect(left).toBeVisible();
  await name.fill("");
  await reopen();
  await expect(name).toHaveValue("");
  await expect(left).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();

  await edit(page);
  await expect(left).toBeVisible();
  await expect(name).toHaveValue("Yeni ad");
  await form.getByRole("button", { name: "Baştan başla" }).click();
  await expect(name).toHaveValue(five.name);
  await expect(name).toBeFocused();
  await expect(left).toHaveCount(0);
});

test("okuma testinden açılan yarım form cihaz değişince de kalır", async ({ page }) => {
  await serve(page, { devices: [analyzer, { ...analyzer, id: 2, name: "Pompa" }] });
  const again = async () => {
    await read(page);
    await readTest(page).getByRole("button", { name: "Bunu her kontrolde oku" }).click();
  };
  const name = dialog(page).getByLabel("Ad", { exact: true });
  await again();
  await name.fill("Gerilim");
  await page.evaluate(() => (location.hash = "#cihaz-2")); // geri tuşu gibi
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole("main")).toBeFocused();
  await again();
  await expect(name).toHaveValue(""); // başka cihazın yarım kalanı karışmaz
  await page.evaluate(() => (location.hash = "#cihaz-1"));
  await again();
  await expect(name).toHaveValue("Gerilim");
  await expect(dialog(page).getByText("Yarım kalan bilgiler duruyor.")).toBeVisible();
});

test("bilinen model beklemeden açılır, yenisi gelince yazılmamış form tazelenir", async ({
  page,
}) => {
  const server = await serve(page, { devices: [withModel], models: [five] });
  await expect(page.locator(".facts")).toContainText(five.name);
  server.models = [{ ...five, name: "Başkasının verdiği ad" }];
  let answer = holdBack(server, "GET /models");
  await edit(page);
  const name = dialog(page).getByLabel("Modelin adı");
  await expect(name).toHaveValue(five.name);
  answer();
  await expect(name).toHaveValue("Başkasının verdiği ad");
  await expect(name).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  server.models = [{ ...five, name: "Üçüncü ad" }];
  answer = holdBack(server, "GET /models");
  await edit(page);
  await name.fill("Benim yazdığım");
  const loaded = page.waitForResponse((response) => response.url().endsWith("/api/models"));
  answer();
  await loaded;
  await page.waitForTimeout(300);
  await expect(name).toHaveValue("Benim yazdığım");
});

test("kaydetmek yavaş listeyi beklemez, geç gelen eski liste kaydedileni ezmez", async ({
  page,
}) => {
  const server = await serve(page, { devices: [withModel], models: [five] });
  const facts = page.locator(".facts");
  await expect(facts).toContainText(five.name);
  const answer = holdBack(server, "GET /models");
  const asked = page.waitForRequest("**/api/models");
  await edit(page);
  await asked;
  await dialog(page).getByLabel("Modelin adı").fill("Yeni ad");
  server.hold = {}; // yalnızca ilk liste bekler
  await dialog(page).getByRole("button", { name: "Kaydet" }).click();
  await expect(dialog(page)).toBeHidden();
  expect(server.writes.map(({ call }) => call)).toEqual(["PUT /models/7"]);
  await expect(facts).toContainText("Yeni ad");

  const lists: string[] = [];
  page.on("response", async (response) => {
    if (response.url().endsWith("/api/models")) lists.push((await response.json())[0].name);
  });
  answer();
  await expect.poll(() => lists).toEqual([five.name, "Yeni ad"]);
  await expect(facts).toContainText("Yeni ad");
});
