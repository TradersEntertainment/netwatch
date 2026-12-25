import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device, Reason } from "./api.ts";
import { commonCauses } from "./common.ts";
import { blocks, byUrgency, dropTimes, groups, needsCare, type Filter } from "./list.ts";

let id = 0;
function device(name: string, state: Device["state"], more: Partial<Device> = {}): Device {
  return {
    id: ++id,
    name,
    target: {
      address: `10.0.0.${id}`,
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
    state,
    consecutiveFailures: 0,
    last: null,
    lastAnsweredAt: null,
    firstFailedAt: null,
    values: null,
    valuesReadAt: null,
    ...more,
  };
}
const failing = (reason: Reason) => ({
  last: { checkedAt: "", reason, latencyMs: null, pingReplied: null, detail: null },
});

const pump = device("Pompa", "OK");
const furnace = device("Isıtıcı", "ERISILEMEZ", failing("REFUSED"));
const slow = device("Kamera", "UYARI");
const first = device("Kazan", "OK", failing("TIMEOUT")); // ilk başarısız kontrol
const off = device("Eski", "ERISILEMEZ", { enabled: false, ...failing("TIMEOUT") });
const all = [pump, furnace, slow, first, off];

const names = (filter: Filter, query = "") =>
  groups(all, filter, query).flatMap((group) => group.devices.map(({ name }) => name));

test("sorunlu cihaz en üstte, izlenmeyen en altta durur", () => {
  assert.deepEqual(names("all"), ["Isıtıcı", "Kamera", "Kazan", "Pompa", "Eski"]);
  assert.equal(byUrgency(all)[0], furnace);
  assert.deepEqual(
    groups(all).map(({ status }) => status),
    ["down", "warn", "ok", "paused"],
  );
});

test("son kontrolü başarısız olan cihaz da sorunlu sayılır, izlenmeyen sayılmaz", () => {
  assert.equal(needsCare(first), true);
  assert.equal(needsCare(off), false);
  assert.deepEqual(names("care"), ["Isıtıcı", "Kamera", "Kazan"]);
  assert.deepEqual(names("fine"), ["Pompa", "Eski"]);
});

test("henüz cevap vermemiş cihaz erişilemeyenlerin hemen altında durur", () => {
  const fresh = device("Yeni pompa", null, failing("NO_RESPONSE"));
  assert.deepEqual(
    groups([pump, slow, fresh, furnace]).map(({ status }) => status),
    ["down", "trying", "warn", "ok"],
  );
  assert.equal(needsCare(fresh), true);
});

test("arama ada, adrese ve protokole bakar, Türkçe harfleri tanır", () => {
  assert.deepEqual(names("all", "ISITICI"), ["Isıtıcı"]);
  const inverter = device("SIEMENS INVERTER", "OK");
  for (const query of ["siemens", "Siemens inverter", "SİEMENS"])
    assert.equal(groups([inverter], "all", query).length, 1);
  assert.deepEqual(names("all", pump.target.address), ["Pompa"]);
  assert.deepEqual(names("all", " modbus  kam "), ["Kamera"]);
  assert.deepEqual(names("all", "yok"), []);
});

test("arama Slave ID'yi tam bulur, duruma da bakar", () => {
  const at = (unitId: number, more: Partial<Device> = {}) =>
    device(`Sayaç ${unitId}`, "OK", {
      target: { ...pump.target, address: "10.20.1.5", port: 5020, unitId },
      ...more,
    });
  const camera = { ...pump.target, protocol: "PING", port: null, unitId: null } as const;
  const some = [at(4), at(14), at(5), device("Slave kamera 4", "UYARI", { target: camera })];
  const found = (query: string) =>
    groups(some, "all", query).flatMap(({ devices }) => devices.map(({ name }) => name));

  for (const query of ["slave 4", "Slave ID 4", "SLAVE ID 4", "id 4", "10.20.1.5 slave 4"])
    assert.deepEqual(found(query), ["Sayaç 4"], query);
  assert.deepEqual(found("slave id 5 sayaç"), ["Sayaç 5"]);
  assert.deepEqual(found("slave 50"), []);
  // Yalnız başına sayı adda, adreste ya da Slave ID'de aranır. 117, 17 aranınca Slave ID'siyle çıkmaz
  some.push(at(17, { name: "Kazan" }), at(117, { name: "Vana" }));
  assert.deepEqual(found("17"), ["Kazan"]);
  assert.deepEqual(found("10.20.1.5 17"), ["Kazan"]);
  some.length = 4;
  assert.equal(found("slave").length, 4); // numara henüz yazılmadı
  assert.deepEqual(found("yavaş"), ["Slave kamera 4"]);
  assert.deepEqual(found("yok"), []);
});

test("bölümün içi ada göre dizilir, son kontrolü başarısız olan öne geçer", () => {
  const cameras = ["Kamera 10", "kamera 2", "Kamera 1"].map((name) => device(name, "OK"));
  const late = device("Zemin pompası", "OK", failing("TIMEOUT"));
  assert.deepEqual(
    byUrgency([...cameras, late]).map(({ name }) => name),
    ["Zemin pompası", "Kamera 1", "kamera 2", "Kamera 10"],
  );
});

test("panel açıkken kopan cihaz en üste çıkar, en yeni kopan ilk sıradadır", () => {
  const was = [
    device("A", "ERISILEMEZ"),
    device("B", "OK"),
    device("C", "UYARI"),
    device("D", null),
  ];
  const down = (which: Device[]) =>
    was.map((one) => (which.includes(one) ? { ...one, state: "ERISILEMEZ" as const } : one));
  const [, b, c, d] = was;

  const first = dropTimes(new Map(), was, down([b, d]), 1000);
  assert.deepEqual([...first], [[b.id, 1000]]); // A zaten kopuktu, D hiç cevap vermedi
  const second = dropTimes(first, down([b, d]), down([b, c, d]), 2000);
  assert.deepEqual(
    groups(down([b, c, d]), "all", "", second)[0].devices.map(({ name }) => name),
    ["C", "B", "A", "D"],
  );
  assert.deepEqual([...dropTimes(second, down([b, c, d]), was, 3000)], []); // hepsi düzeldi
});

test("aynı adreste aynı sebeple susan en az üç cihaz tek satır olur", () => {
  const behind = (
    unitId: number,
    reason: Reason = "TIMEOUT",
    pingReplied: boolean | null = false,
  ) =>
    device(`Sayaç ${10 - unitId}`, "ERISILEMEZ", {
      target: { ...pump.target, address: "10.20.2.5", unitId },
      last: { ...failing(reason).last, pingReplied },
    });
  const ids = (devices: Device[]) =>
    blocks(byUrgency(devices), commonCauses(devices)).map((block) =>
      block.devices.map(({ target }) => target.unitId),
    );

  assert.deepEqual(ids([behind(3), furnace, behind(1), behind(2)]), [[1], [1, 2, 3]]);
  assert.deepEqual(ids([behind(1), behind(2)]), [[2], [1]]);
  assert.deepEqual(ids([behind(1), behind(2), behind(3, "TIMEOUT", true)]), [[3], [2], [1]]);
  assert.deepEqual(ids([behind(1), behind(2), behind(3, "REFUSED")]), [[3], [2], [1]]);
  // İki cihaz birleşmiyorsa ada göre sıra da bozulmaz
  assert.deepEqual(ids([behind(1), behind(3), device("Sayaç 8", "ERISILEMEZ")]), [[3], [1], [1]]);

  const three = [behind(1), behind(2), behind(3)];
  const working = device("Çalışan", "OK", { target: three[0].target });
  const title = (devices: Device[]) => commonCauses(devices).map((common) => common.title);
  assert.deepEqual(title([...three, off, pump]), ["Bu adresteki 3 cihazın hepsi"]);
  assert.deepEqual(title([...three, working, { ...working, enabled: false }]), [
    "Bu adresteki 4 cihazdan 3 tanesi",
  ]);
});

test("ortak satır adrese göre dizilir, aramada azı görünürse cihazların kendi satırı kalır", () => {
  const all = ["10.20.3.11", "10.20.3.2", "10.20.3.30"].map((address, i) =>
    device(["Kazan", "Pompa", "Vana"][i], "ERISILEMEZ", {
      target: { ...pump.target, address },
      last: { ...failing("TIMEOUT").last, pingReplied: false },
      lastAnsweredAt: "2026-12-25T10:00:00Z",
      firstFailedAt: "2026-12-25T10:00:30Z",
    }),
  );
  const commons = commonCauses(all);
  const [row, ...others] = blocks(byUrgency(all), commons);
  assert.equal(others.length, 0);
  assert.deepEqual(
    row.devices.map(({ name }) => name),
    ["Pompa", "Kazan", "Vana"],
  );
  // Ortak sebep görünenlerden değil bütün cihazlardan çıkar, tek kalan satırda da yazar
  const found = blocks([all[0], pump], commons);
  assert.deepEqual(
    found.map(({ devices, common }) => [devices.length, common]),
    [
      [1, commons[0]],
      [1, undefined],
    ],
  );
});
