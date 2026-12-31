import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

/** Docker ağında simülatörlerin adresi (docker-compose.yml) */
const MODBUS = "198.51.100.10";
const SNMP = "198.51.100.20";
const SIMULATOR = process.env.NETWATCH_MODBUS_SIM ?? "http://localhost:8081";

/** Soldaki listede cihazın satırı. Basınca sağda cihazın kendisi açılır. */
const row = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Cihazlar" }).getByRole("link").filter({ hasText: name });

/** Ekleme formunu açar. Açılış bitince odak "Ad" kutusuna gider, ondan önce yazılan oraya kaçar. */
async function openForm(page: Page) {
  await page.getByRole("button", { name: "Cihaz ekle" }).click();
  const form = page.getByRole("dialog");
  await expect(form).not.toHaveClass(/enter-active/); // imleç açılış bitince bir kez daha yerleşir
  await expect(form.getByLabel("Ad", { exact: true })).toBeFocused();
  return form;
}

/** Modbus simülatörüne arıza kuralı koyar. Boş liste arızaları kaldırır. */
async function setFaults(request: APIRequestContext, faults: object[]) {
  const response = await request.post(`${SIMULATOR}/api/faults/preset`, { data: faults });
  expect(response.ok(), await response.text()).toBe(true);
}

/** Modeli kullanan cihaz varken model silinmez, bu yüzden önce cihazlar silinir. */
async function removeTestDevices(request: APIRequestContext) {
  for (const path of ["/api/devices", "/api/models"])
    for (const { id, name } of await (await request.get(path)).json())
      if (name.startsWith("Deneme")) await request.delete(`${path}/${id}`);
}

const REGISTER = { registerType: "INPUT_REGISTER", registerAddress: 0, format: "FLOAT32" };
async function create(request: APIRequestContext, path: string, data: object) {
  const response = await request.post(path, { data });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()).id as number;
}

test.beforeEach(async ({ request }) => {
  await setFaults(request, []);
  await removeTestDevices(request);
});
test.afterAll(async ({ request }) => {
  await setFaults(request, []);
  await removeTestDevices(request);
});

test("sayfanın dosyaları sıkıştırılarak gelir", async ({ page }) => {
  const script = page.waitForResponse(/\/assets\/.*\.js$/);
  await page.goto("/");
  expect((await (await script).allHeaders())["content-encoding"]).toBe("gzip");
});

test("örnek cihazların durumu ve sebebi görünür", async ({ page }) => {
  await page.goto("/");
  await expect(row(page, "Enerji analizörü")).toContainText("Çalışıyor");
  await expect(row(page, "Sıcaklık sensörü")).toContainText("Çalışıyor");
  await expect(row(page, "Ağ anahtarı")).toContainText("Çalışıyor");
  await expect(row(page, "Örnek: yanlış port")).toContainText("Ağ tamam ama port kapalı");
  await expect(row(page, "Örnek: yanlış Slave ID")).toContainText("Modbus cevap vermiyor");
  await expect(row(page, "Örnek: yanlış community")).toContainText("SNMP cevap vermiyor");
  await expect(row(page, "Örnek: olmayan cihaz")).toContainText("Cihazdan hiç cevap yok");

  await row(page, "Örnek: yanlış community").click();
  await expect(page.getByRole("heading", { name: "Örnek: yanlış community" })).toBeVisible();
  await expect(page.getByText("Community doğru mu?")).toBeVisible();
  const path = page.getByRole("list", { name: "Bağlantı adımları" });
  await expect(path).toHaveText(/Ağ\s*Tamam\s*SNMP 1161\s*Takıldı\s*Değer okuma\s*Bakılmadı/);
  await expect(page.locator(".drop-fail")).toHaveCount(1); // kesikten teşhise inen çizgi
  await expect(page.getByRole("heading", { name: "Okuma testi" })).toBeVisible();
  await expect(page.getByText(/Son \d+ kontrol/)).toBeVisible();
});

test("cihaz denenir, eklenir, düzenlenir, silinir", async ({ page }) => {
  await page.goto("/");
  const form = await openForm(page);
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form.getByText("Ad yaz")).toBeVisible();
  await expect(form.getByText("Adres yaz")).toBeVisible();

  await form.getByLabel("Ad", { exact: true }).fill("Deneme sensörü");
  await form.getByLabel("IP adresi").fill(MODBUS);
  await form.getByLabel("Port").fill("5020");
  await form.getByLabel("Slave ID").fill("9"); // simülatörde böyle bir cihaz yok
  await form.getByText("Diğer ayarlar").click();
  await form.getByLabel("Bekleme süresi").fill("500");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Port açık ama Modbus cevap vermiyor")).toBeVisible();

  await form.getByLabel("Slave ID").fill("2");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Cihaz cevap veriyor")).toBeVisible();

  // Kaydetmek süren denemeyi beklemez
  await page.route("**/api/check", () => {}); // cevabı hiç gelmez
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole("heading", { name: "Deneme sensörü" })).toBeVisible(); // kendiliğinden açıldı
  await expect(row(page, "Deneme sensörü")).toContainText("Çalışıyor");
  await page.getByRole("button", { name: "Değeri oku" }).click();
  await expect(page.getByText("Cihazda bu register yok")).toBeVisible();

  await page.getByRole("button", { name: "Deneme sensörü cihazını düzenle" }).click();
  await form.getByRole("radio", { name: "SNMP v2c" }).click();
  await form.getByLabel("IP adresi").fill(SNMP);
  await form.getByLabel("Port").fill("1161");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(row(page, "Deneme sensörü")).toContainText(`${SNMP}:1161`);
  await expect(page.getByText("Cihazda bu register yok")).toHaveCount(0); // eski adresin sonucu
  await expect(row(page, "Deneme sensörü")).toContainText("Çalışıyor");

  await page.getByRole("button", { name: "Deneme sensörü cihazını sil" }).click();
  await page.getByRole("button", { name: "Sil", exact: true }).click();
  await expect(row(page, "Deneme sensörü")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Deneme sensörü" })).toHaveCount(0);
  await expect(page.getByRole("main")).toBeFocused();
});

test("silinmiş cihazın bağlantısıyla gelene söylenir", async ({ page }) => {
  await page.goto("/#cihaz-999999");
  await expect(page.getByText("Bu cihaz artık yok")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("kaydedilemeyen form açık kalır, bağlantı kopsa da kaydedilen cihaz görünür", async ({
  page,
}) => {
  await page.goto("/");
  const form = await openForm(page);
  await form.getByLabel("Ad", { exact: true }).fill("Deneme kopuk");
  await form.getByLabel("IP adresi").fill(MODBUS);

  let blocked = "POST";
  await page.route("**/api/devices", (route) =>
    route.request().method() === blocked ? route.abort() : route.continue(),
  );
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form.getByRole("alert")).toHaveText("Sunucuya ulaşılamadı");

  blocked = "GET"; // kayıt gider ama liste alınamaz
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole("heading", { name: "Deneme kopuk" })).toBeVisible();
  await expect(page.getByText(/^Sunucuya ulaşılamıyor\. Son bilgi/)).toBeVisible();
  await expect(page.getByText("Bu cihaz artık yok")).toHaveCount(0);

  blocked = "";
  await expect(page.getByText(/^Sunucuya ulaşılamıyor\. Son bilgi/)).toBeHidden();
});

test("geç biten ilk deneme ikincinin sonucunu silmez", async ({ page }) => {
  await page.goto("/");
  const form = await openForm(page);
  let asked = 0;
  await page.route("**/api/check", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ++asked === 1 ? 1500 : 2500));
    await route.continue();
  });
  await form.getByLabel("IP adresi").fill(MODBUS);
  await form.getByLabel("Port").fill("5099");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form.getByText("Ad yaz")).toBeVisible();

  await form.getByLabel("Port").fill("5020");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Cihaz cevap veriyor")).toBeVisible();
  expect(asked).toBe(2);
});

test("protokol değişince görünmeyen kutudaki yanlış denemeyi ve kaydı engellemez", async ({
  page,
}) => {
  await page.goto("/");
  const form = await openForm(page);
  await form.getByLabel("IP adresi").fill(MODBUS);
  await form.getByLabel("Slave ID").fill("999");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Slave ID 0 ile 255 arasında olmalı")).toBeVisible();

  await form.getByRole("radio", { name: "TCP", exact: true }).click();
  await form.getByLabel("Port").fill("5020");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Port 5020 açık")).toBeVisible();
});

test("önerilen cihazın üstünde geri düğmesi ve Alt tuşu geçmişe kayıt eklemez", async ({
  page,
}) => {
  await page.goto("/");
  const pane = page.getByRole("main");
  await pane.getByRole("heading", { level: 2 }).waitFor();
  const entries = await page.evaluate(() => history.length);
  await pane.focus();
  await page.keyboard.press("Alt");
  await pane.dispatchEvent("pointerdown", { button: 3 });
  expect(await page.evaluate(() => [history.length, location.hash])).toEqual([entries, ""]);
  await page.keyboard.press("Tab");
  await expect(page).toHaveURL(/#cihaz-\d+$/);
});

test("açık cihaz başkası tarafından silinince yarım kalan form kaybolmaz", async ({
  page,
  request,
}) => {
  const target = { protocol: "PING", address: MODBUS, timeoutMs: 500 };
  const response = await request.post("/api/devices", {
    data: { name: "Deneme silinecek", target, intervalSeconds: 60, enabled: true },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { id } = await response.json();

  await page.goto(`/#cihaz-${id}`);
  await expect(page.getByRole("heading", { name: "Deneme silinecek" })).toBeVisible();
  const name = (await openForm(page)).getByLabel("Ad", { exact: true });
  await name.fill("Deneme yarım");
  await request.delete(`/api/devices/${id}`);
  await expect(page).toHaveURL(/\/$/);
  await expect(name).toHaveValue("Deneme yarım");
  await expect(name).toBeFocused();
});

test("klavyeyle: sayının ortası düzeltilir, açık cihazın satırı cihaza götürür", async ({
  page,
}) => {
  await page.goto("/");
  await row(page, "Enerji analizörü").press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await row(page, "Enerji analizörü").press("Enter"); // zaten açık
  await expect(page.getByRole("main")).toBeFocused();

  const address = page.getByLabel("Register adresi");
  await address.fill("1000");
  await address.press("Home");
  await address.press("Delete");
  await address.pressSequentially("x2");
  await expect(address).toHaveValue("2000");
});

test("sorunlu cihazlar üstte durur, liste süzülür ve aranır", async ({ page }) => {
  await page.goto("/");
  const rows = page.getByRole("navigation", { name: "Cihazlar" }).getByRole("link");
  await expect(rows.first()).toContainText("Erişilemiyor");
  await expect(rows.last()).toContainText("Çalışıyor");

  await page.getByRole("button", { name: /^Diğerleri/ }).click();
  await expect(row(page, "Enerji analizörü")).toBeVisible();
  await expect(row(page, "Örnek: yanlış port")).toHaveCount(0);
  await page.getByRole("button", { name: /^Hepsi/ }).click();

  await page.getByLabel("Cihaz ara").fill("ANAHTARI");
  await expect(rows).toHaveCount(1);
  await expect(row(page, "Ağ anahtarı")).toBeVisible();
  await page.getByLabel("Cihaz ara").fill("böyle cihaz yok");
  await expect(page.getByText("Aramaya uyan cihaz yok.")).toBeVisible();
});

test("telefonda liste ve cihaz ayrı ekrandır, geri tuşu listeye döner", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  const title = page.getByRole("heading", { name: "Örnek: yanlış port" });
  await expect(row(page, "Örnek: yanlış port")).toBeVisible();
  await expect(title).toBeHidden();

  await row(page, "Örnek: yanlış port").click();
  await expect(title).toBeVisible();
  await expect(row(page, "Örnek: yanlış port")).toBeHidden();
  await page.goBack();
  await expect(title).toBeHidden();
  await expect(row(page, "Örnek: yanlış port")).toBeFocused();

  await row(page, "Örnek: yanlış port").click();
  await page.getByRole("button", { name: "Cihazlar" }).click();
  await expect(row(page, "Örnek: yanlış port")).toBeVisible();
});

test("sesli uyarı kapalı başlar, açılınca sonraki açılışta da açıktır", async ({ page }) => {
  await page.goto("/");
  const sound = page.getByRole("button", { name: "Sesli uyarı" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  const note = page.waitForResponse((response) => response.url().includes("nota"));
  await sound.click();
  expect((await note).status()).toBe(200);
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
});

test("simülatörde Timeout düğmesine basınca panel sebebi söyler, sonra düzelir", async ({
  page,
  request,
}) => {
  await request.post("/api/devices", {
    data: {
      name: "Deneme analizörü",
      target: { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, unitId: 1, timeoutMs: 500 },
      intervalSeconds: 5,
      enabled: true,
    },
  });
  await page.goto("/");
  await expect(row(page, "Deneme analizörü")).toContainText("Çalışıyor");

  const simulator = await page.context().newPage();
  await simulator.goto(SIMULATOR);
  await simulator.getByText("Enerji-analizoru").first().click();
  await simulator.locator('[data-i18n="tab.faults"]').click();
  await simulator.getByRole("button", { name: "Timeout", exact: true }).click();

  const device = row(page, "Deneme analizörü");
  await expect(device).toContainText("Port açık ama Modbus cevap vermiyor");
  await expect(device).toContainText("Erişilemiyor", { timeout: 25_000 });

  simulator.on("dialog", (question) => question.accept());
  await simulator.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(device).toContainText("Çalışıyor");
});

test("ağ geçidinin arkasındaki cihazlar birlikte susunca ortak sebep yazar", async ({
  page,
  request,
}) => {
  const target = { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, timeoutMs: 500 };
  const names = ["Deneme sayaç 1", "Deneme sayaç 2", "Deneme sayaç 3"];
  for (const [i, name] of names.entries())
    await create(request, "/api/devices", {
      name,
      target: { ...target, unitId: i ? 2 : 1 }, // simülatörde iki cihaz var
      intervalSeconds: 5,
      enabled: true,
    });
  await page.goto("/");
  for (const name of names) await expect(row(page, name)).toContainText("Çalışıyor");

  await setFaults(request, [{ id: "deneme", action: "no_response", params: {} }]);
  const shared = page.getByRole("button", { name: /Bu adresteki \d+ cihaz/ });
  await expect(shared).toContainText("Büyük ihtimalle geçidin arkasındaki hatta (RS-485)", {
    timeout: 35_000,
  });
  await setFaults(request, []);
  await expect(shared).toHaveCount(0, { timeout: 30_000 });
});

/** Simülatörün her arızası doğru sebebe çevriliyor mu? null: cihaz erişilebilir sayılır. */
const FAULTS: [action: string, params: object, reason: string | null][] = [
  ["no_response", {}, "NO_RESPONSE"],
  ["exception", { code: 4 }, "DEVICE_ERROR"],
  ["exception", { code: 10 }, "GATEWAY_TARGET"],
  ["exception", { code: 11 }, "GATEWAY_TARGET"],
  ["disconnect", {}, "CONNECTION_CLOSED"],
  ["refuse_connections", {}, "CONNECTION_CLOSED"],
  ["wrong_transaction_id", {}, "PROTOCOL_ERROR"],
  ["wrong_unit_id", {}, "PROTOCOL_ERROR"],
  ["busy", { seconds: 5 }, null],
  ["delay", { ms: 400 }, null],
];
for (const [action, params, reason] of FAULTS) {
  test(`arıza ${action} ${JSON.stringify(params)}: ${reason ?? "erişilebilir"}`, async ({
    request,
  }) => {
    await setFaults(request, [{ id: "deneme", action, params }]);
    const response = await request.post("/api/check", {
      data: { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, unitId: 1, timeoutMs: 1000 },
    });
    const result = await response.json();
    expect(result.reason).toBe(reason);
    // Simülatörün saati bir iki milisaniye erken uyanabilir
    if (action === "delay") expect(result.latencyMs).toBeGreaterThan(390);
  });
}

/** Cihaz eklerken sık yapılan yanlışlar. İlk hatada durulur, sebep o adıma aittir. */
const MISTAKES: [mistake: string, target: object, reason: string][] = [
  ["yanlış IP", { address: "198.51.100.99" }, "TIMEOUT|NO_ROUTE"],
  ["yanlış port", { port: 5099 }, "REFUSED"],
  ["başka servisin portu", { port: 8081 }, "PROTOCOL_ERROR"],
  ["RTU over TCP portu", { port: 5021 }, "NO_RESPONSE"],
  ["yanlış Slave ID", { unitId: 9 }, "NO_RESPONSE"],
  ["SNMP cihazına Modbus", { address: SNMP, port: 502 }, "REFUSED"],
  [
    "yanlış community",
    { address: SNMP, protocol: "SNMP_V2C", port: 1161, community: "yanlis" },
    "TIMEOUT",
  ],
  ["SNMP'de yanlış port", { address: SNMP, protocol: "SNMP_V2C", port: 161 }, "REFUSED"],
];
for (const [mistake, target, reason] of MISTAKES) {
  test(`yanlış ayar, ${mistake}: ${reason}`, async ({ request }) => {
    const correct = { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, unitId: 1 };
    const response = await request.post("/api/check", {
      data: { ...correct, timeoutMs: 1000, ...target },
    });
    expect((await response.json()).reason).toMatch(new RegExp(`^(${reason})$`));
  });
}

const ANALYZER = { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, unitId: 1, timeoutMs: 500 };

test("okuma testi ekranda değeri, süreyi ve hatayı gösterir", async ({ page, request }) => {
  const input = { name: "Deneme okuma", target: ANALYZER, intervalSeconds: 3600, enabled: true };
  await page.goto(`/#cihaz-${await create(request, "/api/devices", input)}`);
  const test = page.getByRole("region", { name: "Okuma testi" });
  const choose = async (label: string, option: string) => {
    await test.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };

  // Şebeke gerilimi: input register 0, ondalıklı
  await choose("Register tipi", "Input register");
  await choose("Veri tipi", "FLOAT32, ondalıklı");
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("Değer okundu")).toBeVisible();
  await expect(test.getByText(/^2[0-9]{2}(,\d+)?$/)).toBeVisible();
  await expect(test.getByText(/Cevap süresi [\d,]+ ms/)).toBeVisible();
  const path = page.getByRole("list", { name: "Bağlantı adımları" });
  await expect(path).toHaveText(/Değer okuma\s*2\d\d(,\d+)?\s*$/); // değer hattın üstünde de yazar

  // Olmayan register. Form değişince eski değer ekranda kalmaz
  const address = test.getByLabel("Register adresi");
  await address.press("ControlOrMeta+a");
  await address.pressSequentially("60000"); // kutudan çıkmadan
  await expect(test.getByText("Değer okundu")).toBeHidden();
  await expect(address).toHaveValue("60000");
  await address.press("NumpadEnter");
  await expect(test.getByText("Cihazda bu register yok")).toBeVisible();
  await expect(test.getByText("Modbus hata kodu 2")).toBeVisible();
  await expect(path).toHaveText(/Modbus\s*Tamam\s*Değer okuma\s*Takıldı/);

  // Olmayan Slave ID: erişim tamam değil, okumaya geçilmez
  await test.getByLabel("Slave ID").fill("9");
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("Port açık ama Modbus cevap vermiyor")).toBeVisible({
    timeout: 15_000,
  });
  await expect(test.getByText("Erişim tamam olmadığı için değer okunmadı.")).toBeVisible();

  await test.getByLabel("Slave ID").fill("");
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("Slave ID yaz")).toBeVisible();
});

/** Cihazı ekler ve açar. Arama düğmesi, ilk kontrol sebebi bulunca görünür. */
async function openBroken(page: Page, request: APIRequestContext, name: string, target: object) {
  const id = await create(request, "/api/devices", {
    name,
    target: { address: MODBUS, protocol: "MODBUS_TCP", unitId: 1, timeoutMs: 500, ...target },
    intervalSeconds: 60,
    enabled: true,
  });
  await page.goto(`/#cihaz-${id}`);
  return page.getByRole("region", { name: "Doğru ayarı bulma" });
}

test("doğru port aranır, bulunur, onaylanınca değişir", async ({ page, request }) => {
  const finder = await openBroken(page, request, "Deneme port", { port: 5099 });
  await finder.getByRole("button", { name: "Doğru ayarı ara" }).click();
  await expect(finder.getByText(/Port \d+, Slave ID 1 deneniyor/)).toBeVisible();
  await expect(finder.getByRole("status")).toContainText("Bu ayarla cevap geldi", {
    timeout: 15_000,
  });
  await expect(finder.getByText("Port 502: kapalı")).toBeVisible();
  await expect(finder.getByRole("button", { name: "Yeniden ara" })).toBeFocused();

  // Bulunca değiştirmez, sorar
  const path = page.getByRole("list", { name: "Bağlantı adımları" });
  await expect(path).toContainText("5099");
  const [device] = (await (await request.get("/api/devices")).json()).filter(
    ({ name }: { name: string }) => name === "Deneme port",
  );
  expect(device.target.port).toBe(5099);

  await finder.getByRole("button", { name: "Portu 5020 yap" }).click();
  await expect(page.getByText("Ayar değişti: port 5020, Slave ID 1")).toBeVisible();
  await expect(row(page, "Deneme port")).toContainText("Çalışıyor");
  await expect(finder).toHaveCount(0);
  await expect(page.locator("body")).not.toBeFocused(); // odak kapanan bölümle kaybolmaz
});

test("Slave ID aranırken durdurulur, bulunanın kimin olduğu yazar", async ({ page, request }) => {
  const finder = await openBroken(page, request, "Deneme Slave ID", { port: 5020, unitId: 9 });
  await finder.getByRole("button", { name: "Doğru ayarı ara" }).click();
  // Kayıtlı ayara yeniden bakılmadan öneri çıkmaz
  await expect(finder.getByRole("button", { name: "Slave ID'yi 1 yap" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(finder.getByText("Bu ayarı Enerji analizörü kullanıyor.")).toBeVisible();
  await finder.getByRole("button", { name: "Durdur" }).click();
  await expect(finder.getByRole("status")).toContainText("Arama durduruldu.");
  await expect(finder.getByRole("status")).toContainText(
    "etiketinden ya da belgesinden kontrol et",
  );

  // Ayar elle değişirse eski bulgular silinir
  await page.getByRole("button", { name: "Düzenle" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Slave ID")).toBeFocused(); // önce bakılacak kutu, açılış bitti
  await form.getByLabel("Slave ID").fill("8");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(finder.getByRole("button", { name: "Doğru ayarı ara" })).toBeVisible();
  await expect(finder.getByRole("listitem")).toHaveCount(0);
});

test("doğru ayar bulunamazsa nelere bakıldığı yazar", async ({ page, request }) => {
  const target = { address: "127.0.0.1", port: 5099 };
  const finder = await openBroken(page, request, "Deneme bulunamaz", target);
  await finder.getByRole("button", { name: "Doğru ayarı ara" }).click();
  await expect(finder.getByRole("status")).toContainText("hiçbirinde cevap yok", {
    timeout: 20_000,
  });
  await expect(finder.getByRole("listitem")).toHaveText(
    [5099, 502, 1502, 6607, 5020, 503].map((port) => `Port ${port}: kapalı`),
  );
});

test("community yazıldıktan sonra görünmez, cihaz onunla çalışır", async ({ page, request }) => {
  const target = { address: SNMP, protocol: "SNMP_V2C", port: 1161, timeoutMs: 500 };
  const input = { name: "Deneme gizli", intervalSeconds: 3600, enabled: true };
  const wrong = { ...input, target: { ...target, community: "deneme-yanlis" } };
  const id = await create(request, "/api/devices", wrong);
  expect(await (await request.get("/api/devices")).text()).not.toContain("deneme-yanlis");

  await page.goto(`/#cihaz-${id}`);
  await page.getByRole("button", { name: "Deneme gizli cihazını düzenle" }).click();
  const form = page.getByRole("dialog");
  const community = form.getByLabel("Community");
  await expect(community).toHaveValue("");
  await form.getByRole("button", { name: "Bağlantıyı dene" }).click();
  await expect(form.getByText("Ağ tamam ama SNMP cevap vermiyor")).toBeVisible(); // kayıtlı olan denendi
  await community.fill("public");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form).toBeHidden();
  await expect(row(page, "Deneme gizli")).toContainText("Çalışıyor");

  // Community'ye dokunmadan ad değişir, cihaz çalışmaya ve okunmaya devam eder
  await page.getByRole("button", { name: "Deneme gizli cihazını düzenle" }).click();
  await expect(community).toHaveValue("");
  await form.getByLabel("Ad", { exact: true }).fill("Deneme gizli 2");
  await form.getByRole("button", { name: "Kaydet" }).click();
  await expect(form).toBeHidden();
  await expect(row(page, "Deneme gizli 2")).toContainText("Çalışıyor");
  const readTest = page.getByRole("region", { name: "Okuma testi" });
  await readTest.getByRole("button", { name: "Değeri oku" }).click();
  await expect(readTest.getByText("Değer okundu")).toBeVisible();
});

test("SNMP cihazında ayar aranmaz, community tahmin edilmez", async ({ page }) => {
  await page.goto("/");
  await row(page, "Örnek: yanlış community").click();
  await expect(page.getByText("Community doğru mu?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Doğru ayarı ara" })).toHaveCount(0);
});

test("model eklenir, cihaz modelin değerlerini kendiliğinden okur", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  const models = page.getByRole("dialog");
  await models.getByRole("button", { name: "Model ekle" }).click();
  await models.getByLabel("Modelin adı").fill("Deneme sensör modeli");
  const choose = async (box: Locator, option: string) => {
    await box.click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };

  // Simülatörün sıcaklık sensörü: input register 0 sıcaklık, 1 nem, ikisi de on katı
  const first = models.getByRole("group", { name: "1. değer" });
  await first.getByLabel("Ad", { exact: true }).fill("Sıcaklık");
  await first.getByLabel("Birim").fill("°C");
  await first.getByLabel("Çarpan").fill("sıfır");
  await choose(first.getByRole("combobox", { name: "Register tipi" }), "Input register");
  await choose(first.getByRole("combobox", { name: "Veri tipi" }), "INT16, eksi olabilir");
  await models.getByRole("button", { name: "Kaydet" }).click();
  await expect(first.getByText("Sayı yaz, örneğin 0,1 ya da 10")).toBeVisible();
  await first.getByLabel("Çarpan").fill("0,1");

  // İkinci değer öncekinin tipiyle başlar. Eksik satırda söylenir
  await models.getByRole("button", { name: "Değer ekle" }).click();
  const second = models.getByRole("group", { name: "2. değer" });
  await expect(second.getByLabel("Ad", { exact: true })).toBeFocused();
  await expect(second.getByText("Input register")).toBeVisible();
  await models.getByRole("button", { name: "Kaydet" }).click();
  await expect(second.getByText("Ad yaz")).toBeVisible();
  await expect(first.getByText("Register adresi yaz")).toBeVisible();
  await first.getByLabel("Adres").fill("0");
  await second.getByLabel("Ad", { exact: true }).fill("Nem");
  await second.getByLabel("Çarpan").fill("0.1");
  await second.getByLabel("Adres").fill("9999"); // cihazda yok
  await models.getByRole("button", { name: "Kaydet" }).click();
  await expect(models.getByText("Deneme sensör modeli")).toBeVisible();
  await expect(models.getByText("Modbus, 2 değer, kullanan cihaz yok")).toBeVisible();
  await page.keyboard.press("Escape");

  const form = await openForm(page);
  await form.getByLabel("Ad", { exact: true }).fill("Deneme sensörü");
  await form.getByLabel("IP adresi").fill(MODBUS);
  await form.getByLabel("Port").fill("5020");
  await form.getByLabel("Slave ID").fill("2");
  const model = form.getByRole("combobox", { name: "Model" });
  await model.click();
  await page.keyboard.press("Escape"); // yalnızca açık listeyi kapatır
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(form).toBeVisible();
  await choose(model, "Deneme sensör modeli");
  await form.getByRole("button", { name: "Kaydet" }).click();

  // Biri okunur, biri okunamaz: cihaz çalışır ama eksiği söylenir
  const values = page.getByRole("region", { name: "Değerler" });
  await expect(values.getByText(/^\d\d(,\d)?\s*°C$/)).toBeVisible();
  await expect(values.getByText("Cihazda bu register yok")).toBeVisible();
  await expect(page.getByRole("list", { name: "Bağlantı adımları" })).toHaveText(/1\/2 okundu\s*$/);
  await expect(row(page, "Deneme sensörü")).toContainText("Nem: Cihazda bu register yok");
  await expect(row(page, "Deneme sensörü")).toContainText("Değer okunamıyor");

  // Modeldeki yanlış adres düzelince cihaz kendiliğinden yeniden okunur
  await values.getByRole("button", { name: "Modeli düzenle" }).click();
  await second.getByLabel("Adres").fill("1");
  await models.getByRole("button", { name: "Kaydet" }).click();
  await expect(models).toBeHidden();
  await expect(values.getByText("Cihazda bu register yok")).toBeHidden();
  await expect(values.getByRole("definition")).toHaveText([/^\d\d(,\d)?\s*°C$/, /^\d\d(,\d)?\s*$/]);
  await expect(row(page, "Deneme sensörü")).toContainText("Çalışıyor");

  // Kullanılan model silinmez
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  await models.getByRole("button", { name: "Deneme sensör modeli modelini sil" }).click();
  await expect(models.getByText(/silinemez, 1 cihaz kullanıyor/)).toBeVisible();
});

/** Simülatördeki 3 numaralı cihaz 32 bitlik sayıları ters register sırasıyla yayınlar. */
test("ters sırayla gelen sayı sıra seçilince düzelir, modele de öyle yazılır", async ({
  page,
  request,
}) => {
  const target = { ...ANALYZER, unitId: 3 };
  const input = { name: "Deneme ters", target, intervalSeconds: 3600, enabled: true };
  await page.goto(`/#cihaz-${await create(request, "/api/devices", input)}`);
  const test = page.getByRole("region", { name: "Okuma testi" });
  const choose = async (label: string, option: string) => {
    await test.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  const read = async () => {
    await test.getByRole("button", { name: "Değeri oku" }).click();
    await expect(test.getByText("Değer okundu")).toBeVisible();
  };
  const voltage = /^2[23]\d(,\d+)?$/;

  await choose("Register tipi", "Input register");
  await expect(test.getByRole("combobox", { name: "Register sırası" })).toHaveCount(0);
  await choose("Veri tipi", "FLOAT32, ondalıklı");
  await read();
  await expect(test.locator(".value")).not.toHaveText(voltage);
  await expect(test.getByText(/^FLOAT32, ham değer [0-9A-F]{4} 43[0-9A-F]{2}$/)).toBeVisible();

  await choose("Register sırası", "CDAB");
  await read();
  await expect(test.locator(".value")).toHaveText(voltage);

  // Çarpan ve ekleme testte de uygulanır, cihazdan gelen sayı altında yazar
  await test.getByLabel("Ekle").fill("-1000");
  await expect(test.getByText("Değer okundu")).toBeHidden();
  await read();
  await expect(test.locator(".value")).toHaveText(/^-7[67]\d(,\d+)?$/);
  await expect(test.getByText(/^Cihazdan gelen sayı 2[23]\d(,\d+)?\.$/)).toBeVisible();

  await test.getByRole("button", { name: "Bunu her kontrolde oku" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByRole("combobox", { name: "Register sırası" })).toHaveText("CDAB");
  await expect(form.getByLabel("Ekle", { exact: true })).toHaveValue("-1000");
  await form.getByLabel("Modelin adı").fill("Deneme ters modeli");
  await form.getByLabel("Ad", { exact: true }).fill("Gerilim");
  await form.getByRole("button", { name: "Kaydet" }).click();
  const values = page.getByRole("region", { name: "Değerler" });
  await expect(values.getByRole("definition")).toHaveText([/^-7[67]\d(,\d+)?\s*$/]);
});

/** Modeli olan cihaz. Saatte bir kontrol edilir, test sürerken değerleri kendiliğinden değişmez. */
async function createWithModel(request: APIRequestContext, points: object[], model = "modeli") {
  const modelId = await create(request, "/api/models", {
    name: `Deneme ${model}`,
    kind: "MODBUS",
    points,
  });
  return create(request, "/api/devices", {
    name: "Deneme analizörü",
    target: ANALYZER,
    modelId,
    intervalSeconds: 3600,
    enabled: true,
  });
}
const VOLTAGE = { name: "Gerilim", unit: "V", modbus: REGISTER };

test("cihaz susunca son okunan değerler saatiyle kalır", async ({ page, request }) => {
  await page.goto(`/#cihaz-${await createWithModel(request, [VOLTAGE])}`);
  const values = page.getByRole("region", { name: "Değerler" });
  await expect(values.getByText(/^2\d\d(,\d+)?\s*V$/)).toBeVisible();

  await setFaults(request, [{ action: "no_response", params: {} }]);
  await page.getByRole("button", { name: "Şimdi dene" }).click();
  await expect(values.getByText(/^Son okuma \d\d:\d\d:\d\d\. Son kontrol başarısız/)).toBeVisible();
  await expect(values.getByText(/^2\d\d(,\d+)?\s*V$/)).toBeVisible();
});

test("okuma testinin sonucu hatta bir sonraki otomatik okumaya kadar durur", async ({
  page,
  request,
}) => {
  await page.goto(`/#cihaz-${await createWithModel(request, [VOLTAGE])}`);
  const path = page.getByRole("list", { name: "Bağlantı adımları" });
  await expect(path).toHaveText(/Değer okuma\s*Okundu\s*$/);

  const readTest = page.getByRole("region", { name: "Okuma testi" });
  await readTest.getByLabel("Register adresi").fill("60000");
  await readTest.getByRole("button", { name: "Değeri oku" }).click();
  await expect(path).toHaveText(/Değer okuma\s*Takıldı\s*$/);

  await page.getByRole("button", { name: "Şimdi dene" }).click();
  await expect(path).toHaveText(/Değer okuma\s*Okundu\s*$/);
  await expect(readTest.getByText("Cihazda bu register yok")).toBeVisible(); // kendi kartında kalır
});

test("modeller penceresi klavyeyle: odak kaybolmaz, Escape yalnızca soruyu kapatır", async ({
  page,
  request,
}) => {
  const id = await createWithModel(request, [VOLTAGE, { ...VOLTAGE, name: "İkinci" }, VOLTAGE]);
  await page.goto(`/#cihaz-${id}`);
  const models = page.getByRole("dialog");
  await page.getByRole("button", { name: "Modeli düzenle" }).click();
  await expect(models.getByLabel("Modelin adı")).toBeFocused();
  await page.waitForTimeout(400); // açılış bitince odak başka yere kaymamalı
  await expect(models.getByLabel("Modelin adı")).toBeFocused();

  // Kullanılan modelin protokolü baştan kapalıdır
  await expect(models.getByRole("radio", { name: "SNMP" })).toBeDisabled();
  await models.getByRole("button", { name: "2. değeri çıkar" }).click();
  const second = models.getByRole("group", { name: "2. değer" });
  await expect(second.getByLabel("Ad", { exact: true })).toBeFocused();
  await expect(second.getByLabel("Ad", { exact: true })).toHaveValue("Gerilim");
  await page.keyboard.press("Escape");
  await expect(models).toBeHidden();

  await request.delete(`/api/devices/${id}`);
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  const remove = models.getByRole("button", { name: "Deneme modeli modelini sil" });
  const question = page.getByRole("alertdialog");
  await expect(models.getByText("Modbus, 3 değer, kullanan cihaz yok")).toBeVisible();
  await remove.click();
  await expect(question.getByRole("button", { name: "Vazgeç" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question).toBeHidden();
  await expect(models).toBeVisible();
  await remove.click();
  await question.getByRole("button", { name: "Sil" }).click();
  await expect(remove).toBeHidden();
  await expect(models.locator("button:focus")).toHaveCount(1);

  // Escape önce açık listeyi kapatır, sonra pencereyi
  await models.getByRole("button", { name: "Model ekle" }).click();
  const format = models.getByRole("combobox", { name: "Veri tipi" });
  await format.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(models).toBeVisible();
  await expect(format).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(models).toBeHidden();
});

test("geç gelen cevap yazılmakta olan modeli silmez", async ({ page }) => {
  await page.route("**/api/models", async (route) => {
    if (route.request().method() === "POST") await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await page.goto("/");
  await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
  const models = page.getByRole("dialog");
  await models.getByRole("button", { name: "Model ekle" }).click();
  await models.getByLabel("Modelin adı").fill("Deneme ilk");
  await models.getByLabel("Ad", { exact: true }).fill("Güç");
  await models.getByLabel("Adres").fill("1");
  const saved = page.waitForResponse((response) => response.request().method() === "POST");
  await models.getByRole("button", { name: "Kaydet" }).click();
  await models.getByRole("button", { name: "Vazgeç" }).click();
  await models.getByRole("button", { name: "Model ekle" }).click();
  await models.getByLabel("Modelin adı").fill("Deneme ikinci");
  await saved;
  await page.waitForTimeout(300);
  await expect(models.getByLabel("Modelin adı")).toHaveValue("Deneme ikinci");
});

test("SNMP v1 konuşan cihaz v2c ile aynı modeli kullanır", async ({ page, request }) => {
  await create(request, "/api/models", {
    name: "Deneme anahtar modeli",
    kind: "SNMP",
    points: [
      { name: "Port sayısı", snmp: { oid: "1.3.6.1.2.1.2.1.0" } },
      { name: "Olmayan", snmp: { oid: "1.3.6.1.2.1.99.1.0" } },
    ],
  });
  await page.goto("/");
  const form = await openForm(page);
  await form.getByLabel("Ad", { exact: true }).fill("Deneme anahtarı");
  await form.getByRole("radio", { name: "SNMP v2c" }).click();
  await form.getByLabel("IP adresi").fill(SNMP);
  await form.getByLabel("Port").fill("1161");
  await form.getByRole("combobox", { name: "Model" }).click();
  await page.getByRole("option", { name: "Deneme anahtar modeli" }).click();

  // Sürüm değişince port ve model aynı kalır
  await form.getByRole("radio", { name: "SNMP v1" }).click();
  await expect(form.getByLabel("Port")).toHaveValue("1161");
  await expect(form.getByText("Deneme anahtar modeli")).toBeVisible();
  await form.getByRole("button", { name: "Kaydet" }).click();

  await expect(page.locator(".facts")).toContainText("SNMP v1");
  const values = page.getByRole("region", { name: "Değerler" });
  await expect(values.getByRole("definition")).toHaveText(["2", "Cihazda bu OID yok"]);
});

for (const width of [360, 700, 900, 1280]) {
  test(`${width} piksel genişlikte hiçbir şey ekrandan taşmaz`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const overflow = (selector: string) =>
      page.locator(selector).evaluate((box) => box.scrollWidth - box.clientWidth);
    await expect(row(page, "Enerji analizörü")).toBeVisible();
    expect(await overflow("html")).toBe(0);
    await row(page, "Örnek: yanlış community").click();
    await expect(page.getByRole("heading", { name: "Okuma testi" })).toBeVisible();
    expect(await overflow("html")).toBe(0);
    expect(await overflow("main")).toBe(0);

    await page.goto("/");
    await page.getByRole("button", { name: /^Cihaz modelleri/ }).click();
    await page.getByRole("button", { name: "Model ekle" }).click();
    await expect(page.getByRole("group", { name: "1. değer" })).toBeVisible();
    expect(await overflow("html")).toBe(0);
    expect(await overflow(".p-dialog-content")).toBe(0);

    // PLC etiketleri boşluksuz ve uzundur, model adı da uzun olabilir
    const tag = "KAZAN_DAIRESI_GIDIS_SUYU_SICAKLIGI_ORTALAMASI_1";
    const wrong = { ...VOLTAGE, name: tag, modbus: { ...REGISTER, registerAddress: 60000 } };
    const id = await createWithModel(request, [wrong, { ...VOLTAGE, name: tag }], "m".repeat(90));
    await page.goto(`/#cihaz-${id}`);
    await expect(page.getByRole("term").filter({ hasText: tag })).toHaveCount(2);
    expect(await overflow("html")).toBe(0);
    expect(await overflow("main")).toBe(0);
    await page.getByRole("button", { name: "Deneme analizörü cihazını düzenle" }).click();
    await page.getByRole("combobox", { name: "Model" }).click();
    await expect(page.getByRole("option", { name: /Deneme m+/ })).toBeVisible();
    expect(await overflow("html")).toBe(0);
  });
}

test("okuma testi SNMP'de OID ile okur", async ({ page }) => {
  await page.goto("/");
  await row(page, "Ağ anahtarı").click();
  const test = page.getByRole("region", { name: "Okuma testi" });
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("NetWatch sanal ag anahtari")).toBeVisible();

  await test.getByLabel("OID").fill("1.3.6.1.2.1.99.1.0");
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("Cihazda bu OID yok")).toBeVisible();

  await test.getByLabel("OID").fill("sysDescr");
  await test.getByRole("button", { name: "Değeri oku" }).click();
  await expect(test.getByText("OID sayı ve noktadan oluşur")).toBeVisible();
});

/** Her register tipi ve sayı tipi simülatörden okunuyor mu? */
const POINTS: [point: string, target: object, body: object, value: RegExp][] = [
  [
    "input register, ondalıklı",
    {},
    { modbus: { registerType: "INPUT_REGISTER", registerAddress: 18, format: "FLOAT32" } },
    /^(49|50)(\.\d+)?$/, // şebeke frekansı
  ],
  [
    "input register, 32 bit",
    {},
    { modbus: { registerType: "INPUT_REGISTER", registerAddress: 20, format: "UINT32" } },
    /^\d+$/,
  ],
  [
    "sysUpTime",
    { address: SNMP, protocol: "SNMP_V2C", port: 1161 },
    { snmp: { oid: "1.3.6.1.2.1.1.3.0" } },
    /^(\d+ gün )?\d\d:\d\d:\d\d$/,
  ],
  [
    "arayüz sayısı",
    { address: SNMP, protocol: "SNMP_V2C", port: 1161 },
    { snmp: { oid: ".1.3.6.1.2.1.2.1.0" } },
    /^2$/,
  ],
  [
    "SNMP v1",
    { address: SNMP, protocol: "SNMP_V1", port: 1161 },
    { snmp: { oid: "1.3.6.1.2.1.1.5.0" } },
    /^sanal-anahtar-1$/,
  ],
];
for (const [point, target, body, value] of POINTS) {
  test(`okuma, ${point}`, async ({ request }) => {
    const analyser = { address: MODBUS, protocol: "MODBUS_TCP", port: 5020, unitId: 1 };
    const response = await request.post("/api/read", {
      data: { target: { ...analyser, ...target }, ...body },
    });
    const { read } = await response.json();
    expect(read).toMatchObject({ failure: null, detail: null });
    expect(read.value).toMatch(value);
    expect(read.latencyMs).toBeGreaterThan(0);
  });
}
