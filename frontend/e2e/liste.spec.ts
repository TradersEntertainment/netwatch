import { expect, test, type Page } from "@playwright/test";
import type { Device, Reason } from "../src/api";

/** Sunucunun cevapları uydurmadır, bu testler simülatör istemez. */
const answer = (reason: Reason | null = null) => ({
  checkedAt: new Date().toISOString(),
  reason,
  latencyMs: reason ? null : 12,
  pingReplied: null,
  detail: null,
});
function device(id: number, name: string, address: string, unitId = 1): Device {
  return {
    id,
    name,
    target: {
      address,
      protocol: "MODBUS_TCP",
      port: 502,
      unitId,
      community: null,
      timeoutMs: 3000,
    },
    modelId: null,
    intervalSeconds: 30,
    latencyWarnMs: null,
    enabled: true,
    state: "OK",
    consecutiveFailures: 0,
    last: answer(),
    lastAnsweredAt: null,
    firstFailedAt: null,
    values: null,
    valuesReadAt: null,
  };
}
const sensors = (count: number) =>
  Array.from({ length: count }, (_, i) => device(i + 1, `Sensör ${i + 1}`, `10.0.0.${i + 1}`));
/** Aynı ağ geçidinin arkasındaki cihazlar. Numaraları 101'den başlar. */
const behindGateway = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    fail(device(101 + i, `Sayaç ${count - i}`, "10.20.2.5", i + 1)),
  );
const fail = (device: Device, reason: Reason = "TIMEOUT") =>
  Object.assign(device, { state: "ERISILEMEZ", consecutiveFailures: 3, last: answer(reason) });
const recover = (device: Device) =>
  Object.assign(device, { state: "DUZELDI", consecutiveFailures: 0, last: answer() });

/** Dizideki cihaz değişince panel bunu bir sonraki yenilemede görür. */
async function open(page: Page, devices: Device[], hash = "") {
  await page.route("**/api/**", (route) => {
    const { pathname } = new URL(route.request().url());
    return route.fulfill({ json: pathname === "/api/devices" ? devices : [] });
  });
  await page.goto(`/${hash}`);
  await expect(rows(page).first()).toBeVisible();
}
const list = (page: Page) => page.getByRole("navigation", { name: "Cihazlar" });
const rows = (page: Page) => list(page).getByRole("link");
const row = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByText(name, { exact: true }) });
const shared = (page: Page) => list(page).getByRole("button", { name: /Bu adresteki/ });
const search = (page: Page) => page.getByLabel("Cihaz ara");
const top = async (page: Page, name: string) =>
  Math.round((await row(page, name).boundingBox())!.y);
const group = (page: Page, name: RegExp) => list(page).getByRole("heading", { name });
const groups = (page: Page) => list(page).locator(".groups");
/** Ekranda en az iki yenileme geçer. */
async function refreshes(page: Page) {
  for (let i = 0; i < 2; i++) await page.waitForResponse("**/api/devices");
}

test("panel açıkken kopan cihaz en üste çıkar, farenin altındaki satır kaymaz", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const devices = sensors(40);
  fail(devices[4]);
  await open(page, devices);
  await expect(rows(page).first()).toContainText("Sensör 5");
  await expect(rows(page).first()).not.toContainText("Koptu");

  await row(page, "Sensör 8").hover();
  const before = await top(page, "Sensör 8");
  fail(devices[29]);
  await expect(rows(page).first()).toContainText("Sensör 30");
  await expect(rows(page).first()).toContainText(/Koptu: \d\d:\d\d(?!:)/);
  expect(Math.abs((await top(page, "Sensör 8")) - before)).toBeLessThanOrEqual(1);

  // Kaydırılmış listede de öyle, orada tarayıcı da kendiliğinden düzeltir
  await row(page, "Sensör 25").hover();
  const lower = await top(page, "Sensör 25");
  fail(devices[1]);
  await expect(rows(page).first()).toContainText("Sensör 2");
  expect(Math.abs((await top(page, "Sensör 25")) - lower)).toBeLessThanOrEqual(1);

  recover(devices[29]);
  await expect(row(page, "Sensör 30")).not.toContainText("Koptu");
});

test("farenin altındaki cihazın kendisi yer değiştirince liste peşinden gitmez", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const devices = sensors(60);
  for (const i of [9, 19, 29, 39]) fail(devices[i], "REFUSED");
  await open(page, devices);
  await row(page, "Sensör 10").click();
  recover(devices[9]);
  await expect(group(page, /Erişilemiyor/)).toContainText("3");
  for (const name of ["Sensör 20", "Sensör 30", "Sensör 40"])
    await expect(row(page, name)).toBeInViewport({ ratio: 1 });

  // Kopunca en üste, tek başarısız kontrolde bölümünün başına çıkar. Komşusu en çok bir satır kayar
  await row(page, "Sensör 45").hover();
  let next = await top(page, "Sensör 46");
  fail(devices[44]);
  await expect(rows(page).first()).toContainText("Sensör 45");
  expect(Math.abs((await top(page, "Sensör 46")) - next)).toBeLessThanOrEqual(41);

  await row(page, "Sensör 50").hover();
  next = await top(page, "Sensör 51");
  Object.assign(devices[49], { consecutiveFailures: 1, last: answer("TIMEOUT") });
  await expect(row(page, "Sensör 50")).toContainText("(1/3)");
  expect(Math.abs((await top(page, "Sensör 51")) - next)).toBeLessThanOrEqual(41);
});

test("panelin görmediği kopmanın saati yazılmaz", async ({ page }) => {
  const devices = sensors(5);
  devices.push({ ...device(6, "Yeni pompa", "10.0.0.6"), state: null, last: answer("TIMEOUT") });
  await page.clock.install();
  await open(page, devices);
  fail(devices[5]); // hiç cevap vermemişti
  await expect(row(page, "Yeni pompa")).toContainText("Erişilemiyor");
  await expect(row(page, "Yeni pompa")).not.toContainText("Koptu");

  // Bilgisayar beş dakika uyur, cihaz bu arada kopar
  const last = page.waitForResponse("**/api/devices");
  await page.clock.pauseAt(Date.now() + 60_000);
  await last;
  fail(devices[0]);
  await page.clock.fastForward("05:00");
  await expect(row(page, "Sensör 1")).toContainText("Erişilemiyor");
  await expect(row(page, "Sensör 1")).not.toContainText("Koptu");
});

test("aynı sebeple susan cihazlar tek satırdır, klavyeyle açılıp kapanır", async ({ page }) => {
  const devices = [...sensors(10), ...behindGateway(10)];
  await open(page, devices, "#cihaz-1");
  await expect(shared(page)).toContainText("Bu adresteki 10 cihazın hepsi");
  await expect(shared(page)).toContainText("10.20.2.5:502");
  await expect(group(page, /Erişilemiyor/)).toContainText("10");
  await expect(row(page, "Sayaç 1")).toHaveCount(0);

  await shared(page).press("Enter");
  await expect(shared(page)).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page).first()).toHaveText(/^\s*Sayaç 10\s*Slave ID 1\s*$/);
  await shared(page).press("Space");
  await expect(shared(page)).toHaveAttribute("aria-expanded", "false");
  await expect(shared(page)).toBeFocused();

  // Ortak satır dağılınca odak kaybolmaz
  for (const one of devices.slice(12)) Object.assign(one, { state: "OK", last: answer() });
  await expect(shared(page)).toHaveCount(0);
  await expect(row(page, "Sayaç 10")).toBeFocused();
});

test("aynı ağda birlikte susanlar tek satırda toplanır, ortak sebep sayfalarında da yazar", async ({
  page,
}) => {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const cut = { lastAnsweredAt: ago(5), firstFailedAt: ago(4.6) };
  const devices = ["Kazan PLC", "Pompa PLC", "Vana PLC", "Fan PLC"].map((name, i) =>
    Object.assign(device(301 + i, name, `10.20.3.${11 + i}`), cut),
  );
  for (const one of devices.slice(0, 3)) fail(one);
  const fan = devices[3];
  await open(page, [...sensors(3), device(300, "Trafo", "10.20.3.1"), ...devices]);
  const together = list(page).getByRole("button", { name: /10\.20\.3\.x ağında/ });
  const guess = "Büyük ihtimalle bağlı oldukları ortak switch durdu";
  await expect(together).toContainText("10.20.3.x ağında 3 cihaz");
  await expect(together).toContainText("Kazan PLC, Pompa PLC ve Vana PLC");
  await expect(together).toContainText(guess);
  await expect(together).not.toContainText("10.20.3.11");

  await together.press("Enter");
  await expect(row(page, "Pompa PLC")).toContainText("10.20.3.12:502");
  fail(fan); // satır açıkken dördüncü cihaz da katılır
  await expect(together).toContainText("10.20.3.x ağında 4 cihaz");
  await expect(together).toHaveAttribute("aria-expanded", "true");
  await expect(together).toBeFocused();

  // Cihazın kendi sonucu başlıkta kalır, ortak sebep altında yazar
  await row(page, "Pompa PLC").click();
  const diagnosis = page.getByRole("region", { name: "Teşhis" });
  await expect(diagnosis.getByRole("heading")).toHaveText("Cihazdan hiç cevap yok");
  await expect(diagnosis).toContainText(`10.20.3.x ağında 4 cihaz aynı sıralarda sustu. ${guess}.`);
  await expect(diagnosis).toContainText("Aynı durumdaki cihazlar: Kazan PLC, Vana PLC ve Fan PLC.");
  await expect(page.getByRole("button", { name: "Doğru ayarı ara" })).toHaveCount(0);
  const ownCheck = diagnosis.getByText("Cihaz açık mı, ağ kablosu takılı mı?");
  await expect(ownCheck).toBeHidden();
  await diagnosis.getByText("Sorun yalnız bu cihazdaysa").click();
  await expect(ownCheck).toBeVisible();

  await search(page).fill("kazan");
  await expect(together).toHaveCount(0);
  await expect(row(page, "Kazan PLC")).toContainText(guess);
});

test("telefonda uzun ad ve adres ortak satırdan ve cihaz sayfasından taşmaz", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const cut = { lastAnsweredAt: ago(5), firstFailedAt: ago(4.6) };
  const tag = "KAZAN_DAIRESI_GIDIS_SUYU_SICAKLIGI_ORTALAMASI_";
  const devices = [1, 2, 3].map((i) =>
    fail(
      device(300 + i, `${tag}${i}`, `sicaklik${i}.kazan-dairesi.uretim.ornek`),
      "NAME_NOT_FOUND",
    ),
  );
  for (const one of devices) Object.assign(one, cut);
  await open(page, [...sensors(3), ...devices]);
  const fits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  };
  const together = list(page).getByRole("button", { name: /Adı bulunamayan 3 cihaz/ });
  await expect(together).toContainText("ad sunucusu (DNS)");
  await together.click();
  await expect(row(page, `${tag}2`)).toContainText("sicaklik2.kazan-dairesi.uretim.ornek:502");
  const spilled = await list(page)
    .locator(".row-address")
    .evaluateAll((boxes) => boxes.filter((box) => box.scrollWidth > box.clientWidth).length);
  expect(spilled).toBe(0);
  await fits();

  await row(page, `${tag}2`).click();
  await expect(page.getByText(`Aynı durumdaki cihazlar: ${tag}1 ve ${tag}3.`)).toBeVisible();
  await fits();
});

test("açık cihaz ortak satırın içindeyse satır açık durur", async ({ page }) => {
  await open(page, [...sensors(10), ...behindGateway(10)], "#cihaz-104");
  await expect(shared(page)).toHaveAttribute("aria-expanded", "true");
  await expect(row(page, "Sayaç 7")).toHaveAttribute("aria-current", "true");
  await shared(page).click();
  await refreshes(page);
  await expect(shared(page)).toHaveAttribute("aria-expanded", "false"); // elle kapatılan kapalı kalır

  await search(page).fill("sayaç");
  await expect(row(page, "Sayaç 7")).toBeVisible();
});

test("başka cihaza basılınca açık ortak satır kapanmaz, basılan satır kaymaz", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const other = fail(device(201, "Trafo", "10.9.9.9"), "REFUSED");
  await open(page, [...sensors(20), ...behindGateway(5), other], "#cihaz-101");
  const before = await top(page, "Trafo");
  await row(page, "Trafo").click();
  await expect(row(page, "Trafo")).toHaveAttribute("aria-current", "true");
  await expect(shared(page)).toHaveAttribute("aria-expanded", "true");
  expect(await top(page, "Trafo")).toBe(before);
});

test("önerilen cihaz ortak satırı açmaz, öbür arızalar görünür kalır", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const other = fail(device(201, "Trafo", "10.9.9.9"), "REFUSED");
  await open(page, [...sensors(20), ...behindGateway(10), other]);
  await expect(page.getByRole("main").getByRole("heading", { name: /^Sayaç/ })).toBeVisible();
  await expect(shared(page)).toHaveAttribute("aria-expanded", "false");
  await expect(shared(page)).toHaveAttribute("aria-current", "true");
  await expect(row(page, "Trafo")).toBeInViewport({ ratio: 1 });

  await shared(page).click();
  await expect(shared(page)).not.toHaveAttribute("aria-current"); // işaret cihazın kendisine geçer
  await expect(list(page).locator("a[aria-current]")).toHaveCount(1);
});

test("bağlantıyla açılan cihazın satırı listede görünür, yenileme listeyi kaydırmaz", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page, sensors(40), "#cihaz-40");
  await expect(row(page, "Sensör 40")).toBeInViewport({ ratio: 1 });
  await groups(page).evaluate((box) => (box.scrollTop = 0));
  await refreshes(page);
  await expect(row(page, "Sensör 40")).not.toBeInViewport();

  // Listenin en altında bütünüyle görünen satıra basınca da liste kaymaz
  await row(page, "Sensör 20").evaluate((row) => row.scrollIntoView({ block: "end" }));
  const before = await top(page, "Sensör 20");
  await row(page, "Sensör 20").click();
  await expect(row(page, "Sensör 20")).toHaveAttribute("aria-current", "true");
  expect(await top(page, "Sensör 20")).toBe(before);
});

test("ilk kontrolü biten cihaz ekranda kalır, başka yere bakanın listesini kaydırmaz", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const added = Object.assign(device(41, "Yeni sayaç", "10.0.0.41"), { state: null, last: null });
  await open(page, [...sensors(40), added], "#cihaz-41");
  await expect(group(page, /Kontrol bekleniyor/)).toBeVisible();
  recover(added);
  await expect(group(page, /Kontrol bekleniyor/)).toHaveCount(0);
  await expect(row(page, "Yeni sayaç")).toBeInViewport({ ratio: 1 });

  Object.assign(added, { state: null, last: null });
  await expect(group(page, /Kontrol bekleniyor/)).toBeInViewport();
  await row(page, "Sensör 22").hover();
  const before = await top(page, "Sensör 22");
  recover(added);
  await expect(group(page, /Kontrol bekleniyor/)).toHaveCount(0);
  expect(Math.abs((await top(page, "Sensör 22")) - before)).toBeLessThanOrEqual(1);
});

test("Slave ID aranır, Enter ilk satırı açar, başka süzgeçteki sonuç söylenir", async ({
  page,
}) => {
  const devices = [...sensors(10), device(11, "Kazan", "10.0.0.90", 4), fail(sensors(12)[11])];
  await open(page, devices);
  await page.getByRole("button", { name: /^Sorunlu/ }).click();
  await search(page).fill("slave id 4");
  for (const name of ["Hepsi 1", "Sorunlu 0", "Diğerleri 1"])
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  const elsewhere = "Burada yok, 1 cihaz başka süzgeçte.";
  await expect(list(page).locator(".none")).toContainText(elsewhere);
  await expect(list(page).getByRole("status")).toHaveText(elsewhere);
  await page.getByRole("button", { name: "Hepsinde göster" }).press("Enter");
  await expect(page.getByRole("button", { name: "Hepsi 1" })).toBeFocused();
  await expect(rows(page)).toHaveCount(1);

  await search(page).press("Enter");
  await expect(page.getByRole("heading", { name: "Kazan" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await search(page).fill("böyle cihaz yok");
  await expect(page.getByText("Aramaya uyan cihaz yok.")).toBeVisible();
});

test("telefonda arama ve bölüm başlığı kaydırınca da görünür", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, sensors(40));
  const box = async (selector: string) => {
    const { y, height } = (await list(page).locator(selector).boundingBox())!;
    return [Math.round(y), Math.round(height)];
  };
  await page.evaluate(() => scrollTo(0, 900));
  await expect.poll(() => box(".search")).toEqual([0, 60]);
  expect((await box(".group-head"))[0]).toBe(60);
  await expect(page.getByRole("button", { name: /^Hepsi/ })).not.toBeInViewport();

  // Sunucuya ulaşılamayınca üstte 34 piksellik bir şerit durur
  await page.addStyleTag({ content: ".app { --banner: 34px !important }" });
  await expect.poll(() => box(".search")).toEqual([34, 60]);
  expect((await box(".group-head"))[0]).toBe(94);

  await search(page).fill("sensör"); // sonuçlar uzundur, yine de ilki görünür
  await expect(row(page, "Sensör 1")).toBeInViewport({ ratio: 1 });
  expect(await top(page, "Sensör 1")).toBeGreaterThanOrEqual(94);
  expect((await row(page, "Sensör 1").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test("az cihazda satırların resmi ve kablosu durur, çok cihazda sorunsuzlar kısalır", async ({
  page,
}) => {
  const devices = sensors(8);
  await open(page, devices);
  await expect(list(page).locator(".row img")).toHaveCount(8);
  await expect(list(page).locator(".row .mini")).toHaveCount(8);

  devices.push(...sensors(13).slice(8));
  fail(devices[12]);
  await expect(rows(page)).toHaveCount(13);
  await expect(list(page).locator(".row img")).toHaveCount(1);
  await expect(row(page, "Sensör 1")).toContainText(/10\.0\.0\.1:502\s*Slave ID 1\s*12 ms/);
});
