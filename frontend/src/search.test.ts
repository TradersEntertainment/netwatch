import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device, Reason, Result, Target } from "./api.ts";
import {
  canSearch,
  changeLabel,
  COMMON_PORTS,
  COMMON_UNIT_IDS,
  conclusion as conclude,
  nextSetting,
  patience,
  pauseBefore,
  savedWorks,
  searchMinutes,
  suggestions,
  tried,
  usedBy,
  type Attempt,
  type Setting,
} from "./search.ts";

const result = (reason: Reason | null, change: Partial<Result> = {}): Result => ({
  checkedAt: "2026-12-25T09:00:00Z",
  reason,
  latencyMs: reason ? null : 1,
  pingReplied: null,
  detail: null,
  ...change,
});
type Answer = Reason | null | Result;
const conclusion = (saved: Setting, attempts: Attempt[]) => conclude(saved, attempts, 1000);

/** Aramayı sahte bir cihazda baştan sona yürütür. */
function run(saved: Setting, device: (asked: Setting, turn: number) => Answer): Attempt[] {
  const attempts: Attempt[] = [];
  for (let next; (next = nextSetting(saved, attempts));) {
    const { port, unitId } = next;
    const answer = device(next, attempts.length);
    attempts.push({
      port,
      unitId,
      result: answer && typeof answer === "object" ? answer : result(answer),
    });
    assert.ok(attempts.length <= 200, "arama bitmiyor");
  }
  return attempts;
}
const asked = (attempts: Attempt[]) => attempts.map(({ port, unitId }) => `${port}/${unitId}`);
const labels = (saved: Setting, attempts: Attempt[]) =>
  suggestions(saved, attempts).map((setting) => changeLabel(saved, setting));

test("yanlış portta yalnızca port değişir, Slave ID'ler denenmez", () => {
  const saved = { port: 5099, unitId: 7 };
  const attempts = run(saved, ({ port }) => (port === 1502 ? null : "REFUSED"));
  // Önermeden önce kayıtlı ayara bir kez daha bakılır
  assert.deepEqual(asked(attempts), ["5099/7", "502/7", "1502/7", "5099/7"]);
  assert.deepEqual(labels(saved, attempts), ["Portu 1502 yap"]);
  assert.match(conclusion(saved, attempts), /^Bu ayarla cevap geldi/);
});

test("açık portta yaygın Slave ID'lerin hepsine bakılır, başka porta geçilmez", () => {
  const saved = { port: 5020, unitId: 9 };
  const attempts = run(saved, ({ unitId }) => ([1, 2].includes(unitId) ? null : "NO_RESPONSE"));
  assert.ok(attempts.every(({ port }) => port === 5020));
  assert.deepEqual(asked(attempts).slice(0, 4), ["5020/9", "5020/1", "5020/9", "5020/255"]);
  assert.deepEqual(new Set(attempts.map(({ unitId }) => unitId)), new Set(COMMON_UNIT_IDS));
  assert.equal(attempts.length, COMMON_UNIT_IDS.length + 1); // yalnızca kayıtlı ayar iki kez
  assert.deepEqual(labels(saved, attempts), ["Slave ID'yi 1 yap", "Slave ID'yi 2 yap"]);
  assert.deepEqual(tried(attempts), [
    "Port 5020: açık; cevap veren Slave ID 1, 2; cevapsız Slave ID 0, 3-10, 71, 100, 126, 200, 247, 255",
  ]);
});

test("port da Slave ID de yanlışsa ikisi birden önerilir", () => {
  const saved = { port: 5099, unitId: 42 };
  const attempts = run(saved, ({ port, unitId }) =>
    port !== 502 ? "REFUSED" : unitId === 3 ? null : "NO_RESPONSE",
  );
  assert.deepEqual(labels(saved, attempts), ["Portu 502, Slave ID'yi 3 yap"]);
});

test("kısa süre susup dönen cihazda doğru ayar değiştirilmez", () => {
  const saved = { port: 502, unitId: 5 };
  // Cihaz iki soru boyunca susuyor, sonra her Slave ID'ye cevap veriyor
  const attempts = run(saved, (_, turn) => (turn < 2 ? "NO_RESPONSE" : null));
  assert.deepEqual(asked(attempts), ["502/5", "502/1", "502/255", "502/5"]);
  assert.deepEqual(labels(saved, attempts), []);
  assert.ok(savedWorks(saved, attempts));
  assert.match(conclusion(saved, attempts), /değiştirmene gerek yok/);
  // Kayıtlı ayara yeniden bakılmadan öneri gösterilmez
  assert.deepEqual(labels(saved, attempts.slice(0, 3)), []);
});

test("hiçbir şey bulunamayınca da kayıtlı ayar son kez sorulur", () => {
  const saved = { port: 5099, unitId: 1 };
  const last = COMMON_PORTS.length + 1;
  const attempts = run(saved, (_, turn) => (turn < last ? "REFUSED" : null));
  assert.equal(attempts.length, last + 1);
  assert.match(conclusion(saved, attempts), /kayıtlı ayarıyla cevap verdi/);
});

test("kayıtlı ayar hemen cevap verirse başka bir şey denenmez", () => {
  const saved = { port: 502, unitId: 1 };
  assert.equal(run(saved, () => null).length, 1);
});

test("cevabında başka Slave ID yazan cihaz başka servis sanılmaz", () => {
  const saved = { port: 502, unitId: 5 };
  const foreign = result("PROTOCOL_ERROR", { detail: "Cevap sorulan soruya ait değil" });
  const attempts = run(saved, ({ unitId }) => (unitId === 1 ? null : foreign));
  assert.deepEqual(labels(saved, attempts), ["Slave ID'yi 1 yap"]);

  // Modbus konuşan porta "Modbus kapalı olabilir" denmez
  const text = conclusion(
    saved,
    run(saved, () => foreign),
  );
  assert.match(text, /hiçbirinde cevap yok/);
  assert.doesNotMatch(text, /kapalı/);

  const other = run(saved, () => "PROTOCOL_ERROR");
  assert.deepEqual(asked(other), [...COMMON_PORTS.map((port) => `${port}/5`), "502/5"]);
  assert.equal(tried(other)[0], "Port 502: büyük ihtimalle başka bir servis var");
});

test("ağ geçidinin kendisi olabilecek cevaplar en son sorulur ve sonda önerilir", () => {
  const saved = { port: 502, unitId: 7 };
  const answers = [2, 0, 255];
  const attempts = run(saved, ({ unitId }) => (answers.includes(unitId) ? null : "GATEWAY_TARGET"));
  assert.deepEqual(asked(attempts).slice(-2), ["502/255", "502/0"]);
  assert.deepEqual(labels(saved, attempts), [
    "Slave ID'yi 2 yap",
    "Slave ID'yi 255 yap",
    "Slave ID'yi 0 yap",
  ]);
  assert.match(conclusion(saved, attempts), /cihaz kapalı ya da kablosu çıkmış da olabilir/);

  const silent = run(saved, ({ unitId }) => (answers.includes(unitId) ? null : "NO_RESPONSE"));
  assert.deepEqual(labels(saved, silent), labels(saved, attempts));
});

test("birden geri çeviren cihaza aynı soru bir kez daha sorulur", () => {
  const saved = { port: 502, unitId: 9 };
  const attempts = run(saved, ({ unitId }, turn) =>
    turn === 2 ? "REFUSED" : unitId === 0 ? null : "NO_RESPONSE",
  );
  assert.deepEqual(asked(attempts).slice(0, 5), ["502/9", "502/1", "502/255", "502/255", "502/0"]);
  assert.deepEqual(labels(saved, attempts), ["Slave ID'yi 0 yap"]);
});

test("tek bağlantılı cihazda kayıtlı ayar sonradan cevap verirse öneri kalkar", () => {
  const saved = { port: 502, unitId: 1 };
  const attempts = run(saved, (_, turn) => (turn % 2 ? null : "CONNECTION_CLOSED"));
  assert.deepEqual(asked(attempts), ["502/1", "502/255", "502/1", "502/1"]);
  // Geri çevrilen kayıtlı ayar yeniden sorulmadan da öneri gösterilmez
  assert.deepEqual(labels(saved, attempts.slice(0, 3)), []);
  assert.deepEqual(labels(saved, attempts), []);
  assert.match(conclusion(saved, attempts), /değiştirmene gerek yok/);
});

test("cihaz kayıtlı ayarda hep bağlantıyı kapatıyorsa o ayarın doğru olabileceği söylenir", () => {
  const saved = { port: 502, unitId: 1 };
  const attempts = run(saved, ({ unitId }) => (unitId === 1 ? "CONNECTION_CLOSED" : null));
  assert.ok(labels(saved, attempts).length > 1);
  assert.match(conclusion(saved, attempts), /Yeri dolu olabilir, o ayar doğru da olabilir/);
});

test("cihazın yeri başta doluysa geri çevrilen ayarlara sonda yeniden bakılır", () => {
  const saved = { port: 502, unitId: 9 };
  const attempts = run(saved, ({ unitId }, turn) =>
    turn < 2 ? "CONNECTION_CLOSED" : unitId === 1 ? null : "NO_RESPONSE",
  );
  assert.deepEqual(labels(saved, attempts), ["Slave ID'yi 1 yap"]);
});

test("arama sırasında açılan cihazın sustuğu portlara yeniden bakılır", () => {
  const saved = { port: 5099, unitId: 1 };
  const attempts = run(saved, ({ port }, turn) =>
    turn < 3 ? "TIMEOUT" : port === 502 ? null : "REFUSED",
  );
  assert.deepEqual(labels(saved, attempts), ["Portu 502 yap"]);
});

test("cihaz arama sırasında kaybolursa 'cevap yok' denmez", () => {
  const saved = { port: 502, unitId: 1 };
  const lost = run(saved, (_, turn) => (turn < 4 ? "NO_RESPONSE" : "REFUSED"));
  assert.equal(lost.length, 6);
  assert.match(conclusion(saved, lost), /sesi kesildi/);

  // Portlar arasında ağdan düştü
  const gone = run(saved, (_, turn) => (turn < 2 ? "REFUSED" : "TIMEOUT"));
  assert.match(conclusion(saved, gone), /sesi kesildi/);

  // Önce bir ayar cevap verdi, kayıtlı ayara yeniden bakılamadı: öneri yok
  const unsure = run(
    saved,
    (_, turn) => (["NO_RESPONSE", null, "REFUSED", "REFUSED"] as const)[turn],
  );
  assert.deepEqual(labels(saved, unsure), []);
  assert.match(conclusion(saved, unsure), /sesi kesildi/);
});

test("okunamayan tek bir cevap aramayı kesmez", () => {
  const saved = { port: 502, unitId: 1 };
  const attempts = run(saved, ({ unitId }) =>
    unitId === 2 ? "PROTOCOL_ERROR" : unitId === 5 ? null : "NO_RESPONSE",
  );
  assert.deepEqual(labels(saved, attempts), ["Slave ID'yi 5 yap"]);
});

test("ad sonradan çözülemezse sebep yazar, bulunan öneri kalır", () => {
  const saved = { port: 5099, unitId: 1 };
  const answers = ["REFUSED", null, "NAME_NOT_FOUND"] as const;
  const early = run(saved, (_, turn) => (turn ? "NAME_NOT_FOUND" : "REFUSED"));
  assert.match(conclusion(saved, early), /^Arama yarıda kaldı\. Bu adda bir makine bulunamadı/);
  assert.deepEqual(tried(early), ["Port 5099: kapalı", "Port 502: bakılamadı"]);
  // Kayıtlı ayara yeniden bakılamadıysa öneri de yoktur
  assert.deepEqual(
    labels(
      saved,
      run(saved, (_, turn) => answers[turn]),
    ),
    [],
  );

  const found = { port: 502, unitId: 9 };
  const later = ["NO_RESPONSE", null, "NO_RESPONSE", "NAME_NOT_FOUND"] as const;
  const attempts = run(found, (_, turn) => later[turn]);
  assert.deepEqual(labels(found, attempts), ["Slave ID'yi 1 yap"]);
  assert.match(conclusion(found, attempts), /Kalan ayarlara bakılamadı: Bu adda bir makine/);
});

test("kayıtlı ayar geç cevap veriyorsa bekleme süresi söylenir", () => {
  const saved = { port: 502, unitId: 1 };
  const slow = run(saved, () => result(null, { latencyMs: 1400 }));
  assert.match(conclusion(saved, slow), /bekleme süresini artır/);
});

test("hiçbiri cevap vermezse arama biter, neye bakıldığı yazar", () => {
  const saved = { port: 5099, unitId: 42 };
  const attempts = run(saved, ({ port }) =>
    port === 502
      ? "GATEWAY_TARGET"
      : port === 1502
        ? result("TIMEOUT", { pingReplied: true })
        : "REFUSED",
  );
  assert.match(
    conclusion(saved, attempts),
    /Portu ve Slave ID'yi .* Modbus TCP kapalı da olabilir/,
  );
  // Bu ayarla cevap vermiş cihazda ayar suçlanmaz
  assert.match(
    conclude(saved, attempts, 1000, true),
    /daha önce cevap verdi, sorun büyük ihtimalle ayarda değil\.$/,
  );
  assert.deepEqual(tried(attempts).slice(0, 3), [
    "Port 5099: kapalı",
    "Port 502: açık; cevapsız Slave ID 0-10, 42, 71, 100, 126, 200, 247, 255",
    "Port 1502: cevap yok",
  ]);
});

test("hiçbir porttan ses gelmezse sorun ayarda aranmaz", () => {
  const saved = { port: 502, unitId: 1 };
  const attempts = run(saved, () => result("TIMEOUT", { pingReplied: false }));
  assert.equal(attempts.length, COMMON_PORTS.length + 1);
  assert.match(conclusion(saved, attempts), /büyük ihtimalle ayarda değil/);
});

test("adı bulunamayan cihazda arama hemen durur", () => {
  assert.equal(run({ port: 502, unitId: 1 }, () => "NAME_NOT_FOUND").length, 1);
});

test("ağ geçidi susan cihazı beklerken yeni soru gitmez", () => {
  const saved = { port: 502, unitId: 3 };
  const before = [{ ...saved, result: result("NO_RESPONSE") }];
  assert.equal(patience(500), 3000);
  assert.equal(patience(10_000), 10_000);
  assert.equal(pauseBefore({ port: 502, unitId: 4 }, before), 500);
  assert.equal(pauseBefore(saved, before), 3000); // yeniden sorulan
  assert.equal(searchMinutes(500), 2);
  assert.equal(searchMinutes(10_000), 5);
});

const target = (change: Partial<Target> = {}): Target => ({
  address: "Gecit.local",
  protocol: "MODBUS_TCP",
  port: 502,
  unitId: 1,
  community: null,
  timeoutMs: 1000,
  ...change,
});

test("arama yalnızca port ya da Modbus adımında takılan cihaza önerilir", () => {
  for (const reason of ["REFUSED", "NO_RESPONSE", "GATEWAY_TARGET", "PROTOCOL_ERROR"] as const)
    assert.ok(canSearch(target(), result(reason)), reason);
  // Güvenlik duvarı hem ping'i hem yanlış portu atıyor olabilir
  assert.ok(canSearch(target(), result("TIMEOUT", { pingReplied: false })));
  for (const reason of [
    "NAME_NOT_FOUND",
    "NO_ROUTE",
    "DEVICE_ERROR",
    "CHECK_FAILED",
    null,
  ] as const)
    assert.ok(!canSearch(target(), result(reason)), String(reason));
  assert.ok(!canSearch(target(), null));
  for (const protocol of ["SNMP_V1", "SNMP_V2C", "TCP", "PING"] as const)
    assert.ok(!canSearch(target({ protocol }), result("REFUSED")), protocol);
});

test("bulunan ayarı kullanan başka kayıt söylenir", () => {
  const device = (id: number, change: Partial<Target>) =>
    ({ id, name: `Cihaz ${id}`, target: target(change) }) as Device;
  const mine = device(1, { unitId: 9 });
  const devices = [
    mine,
    device(2, { address: "gecit.LOCAL", unitId: 3 }),
    device(3, { unitId: 4, port: 503 }),
  ];
  assert.equal(usedBy(devices, mine, { port: 502, unitId: 3 })?.name, "Cihaz 2");
  assert.equal(usedBy(devices, mine, { port: 502, unitId: 4 }), undefined);
  assert.equal(usedBy(devices, mine, { port: 502, unitId: 9 }), undefined);
});
