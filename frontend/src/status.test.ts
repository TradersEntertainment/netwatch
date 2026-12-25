import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device, Reason } from "./api.ts";
import {
  answeredText,
  clock,
  deviceStatus,
  endpoint,
  hasAnswered,
  headline,
  isSlow,
  latency,
  moment,
  statusChange,
} from "./status.ts";

const target = {
  address: "10.0.0.1",
  protocol: "TCP" as const,
  port: 80,
  unitId: null,
  community: null,
  timeoutMs: 3000,
};
function device(name: string, state: Device["state"], enabled = true): Device {
  return {
    id: 1,
    name,
    target,
    modelId: null,
    intervalSeconds: 30,
    latencyWarnMs: null,
    enabled,
    state,
    consecutiveFailures: 0,
    last: null,
    lastAnsweredAt: null,
    firstFailedAt: null,
    values: null,
    valuesReadAt: null,
  };
}
const unread = (name: string, state: Device["state"]): Device => ({
  ...device(name, state),
  values: [
    { name: "Nem", unit: "%", value: null, numeric: false, failure: "NO_SUCH_POINT", detail: null },
  ],
});

/** Henüz durumu olmayan cihazın ilk başarısız kontrolü */
const failing = (name: string, reason: Reason): Device => ({
  ...device(name, null),
  consecutiveFailures: 1,
  last: { checkedAt: "", reason, latencyMs: null, pingReplied: null, detail: null },
});

test("cihazın durumu", () => {
  assert.equal(deviceStatus(device("a", "DUZELDI")), "ok");
  assert.equal(deviceStatus(device("a", null)), "unknown");
  assert.equal(deviceStatus(device("a", "ERISILEMEZ", false)), "paused");
  assert.equal(deviceStatus(unread("a", "OK")), "unread");
  assert.equal(deviceStatus(unread("a", "UYARI")), "unread");
  assert.equal(deviceStatus(unread("a", "ERISILEMEZ")), "down"); // eski değerler durumu değiştirmez
});

test("yeni cihazın ilk hatası hemen görünür, NetWatch'ın kendi hatası sayılmaz", () => {
  assert.equal(deviceStatus(failing("a", "NO_RESPONSE")), "trying");
  assert.equal(deviceStatus(failing("a", "DEVICE_ERROR")), "trying");
  assert.equal(deviceStatus(failing("a", "CHECK_FAILED")), "unknown");
  assert.equal(deviceStatus({ ...failing("a", "NO_RESPONSE"), enabled: false }), "paused");
});

test("cihaz bu ayarla daha önce cevap verdi mi?", () => {
  const silent = device("a", "ERISILEMEZ");
  assert.ok(!hasAnswered(silent));
  assert.ok(hasAnswered({ ...silent, lastAnsweredAt: "2026-12-24T10:00:00Z" }));
});

test("değeri okunamayan cihazın yavaşlığı da görülür", () => {
  assert.ok(isSlow(unread("a", "UYARI")));
  assert.ok(!isSlow(unread("a", "OK")));
});

test("eski bir an günüyle yazılır", () => {
  const now = new Date(2026, 11, 24, 0, 30);
  const minutesAgo = (count: number) => new Date(now.getTime() - count * 60_000).toISOString();
  assert.equal(moment(minutesAgo(20), now), clock(minutesAgo(20)));
  assert.equal(moment(minutesAgo(40), now), "23 Aralık 23:50"); // kırk dakika önce ama dün
});

test("ana cümle en kötü durumu söyler", () => {
  const ok = device("Santral", "OK");
  const slow = device("Kamera", "UYARI");
  const down = device("PLC", "ERISILEMEZ");
  assert.equal(headline([ok, slow, down]).text, "PLC: erişilemiyor");
  assert.equal(headline([ok, down, down]).text, "2 cihaza erişilemiyor");
  assert.equal(headline([ok, slow]).text, "Kamera yavaş cevap veriyor");
  assert.equal(headline([ok, slow, unread("Kazan", "OK")]).text, "Kazan: değer okunamıyor");
  assert.equal(headline([ok, device("Yeni", null)]).text, "Kontroller bekleniyor");
  const pump = failing("Yeni pompa PLC", "NO_RESPONSE");
  assert.deepEqual(headline([ok, slow, unread("Kazan", "OK"), pump]), {
    status: "trying",
    text: "Yeni pompa PLC: kontrol başarısız",
  });
  assert.equal(headline([ok, pump, pump]).text, "2 cihazda kontrol başarısız");
  assert.equal(headline([pump, down]).text, "PLC: erişilemiyor");
  assert.equal(headline([ok, ok]).text, "2 cihazın hepsi çalışıyor");
  assert.equal(headline([ok]).text, "Cihaz çalışıyor");
  const off = device("Kapalı", null, false);
  assert.equal(headline([ok, ok, off]).text, "İzlenen 2 cihazın hepsi çalışıyor");
  assert.equal(headline([ok, off]).text, "İzlenen cihaz çalışıyor");
  assert.equal(headline([device("Eski", "OK", false)]).text, "İzlenen cihaz yok");
});

test("adres ve süre yazımı", () => {
  assert.equal(endpoint(target), "10.0.0.1:80");
  assert.equal(endpoint({ ...target, address: "::1" }), "[::1]:80");
  assert.equal(endpoint({ ...target, port: null }), "10.0.0.1");
  assert.equal(latency(0.456), "0,46 ms");
  assert.equal(latency(12.6), "13 ms");
  assert.equal(latency(null), "–");
});

test("son kontrollerin özeti", () => {
  assert.equal(answeredText(30, 30), "Son 30 kontrolün hepsi başarılı");
  assert.equal(answeredText(0, 30), "Son 30 kontrolün hepsi başarısız");
  assert.equal(answeredText(27, 30), "Son 30 kontrolden 3 tanesi başarısız");
  assert.equal(answeredText(30, 30, 23), "Son 30 kontrolün hepsi başarılı, 23 tanesi yavaş");
  assert.equal(answeredText(30, 30, 30), "Son 30 kontrolün hepsi başarılı, hepsi yavaş");
  // Cevap verenlerin hepsi yavaş, ama kontrollerin hepsi değil
  assert.equal(answeredText(27, 30, 27), "Son 30 kontrolden 3 tanesi başarısız, 27 tanesi yavaş");
  assert.equal(answeredText(0, 1), "Son 1 kontrol başarısız");
  assert.equal(answeredText(1, 1), "Son 1 kontrol başarılı");
  assert.equal(answeredText(1, 1, 1), "Son 1 kontrol başarılı, yavaş");
});

test("sesli uyarı yalnızca durum değişince verilir", () => {
  const ok = device("PLC", "OK");
  const down = device("PLC", "ERISILEMEZ");
  const other = { ...device("Kamera", "ERISILEMEZ"), id: 2 };
  assert.equal(statusChange([ok], [down]), "down");
  assert.equal(statusChange([down], [device("PLC", "DUZELDI")]), "ok");
  assert.equal(statusChange([down], [down]), undefined);
  assert.equal(statusChange([failing("PLC", "TIMEOUT")], [down]), "down");
  assert.equal(statusChange([failing("PLC", "TIMEOUT")], [ok]), undefined); // hiç kopmamıştı
  assert.equal(statusChange([], [down]), undefined); // panel yeni açıldı
  assert.equal(statusChange([ok], [ok, other]), undefined); // cihaz yeni eklendi
  assert.equal(statusChange([down], [{ ...down, enabled: false }]), undefined); // izleme kapatıldı
  assert.equal(statusChange([ok, other], [down, { ...other, state: "OK" }]), "down");
});
