import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device, DeviceModel, PointValue, ReadOutcome } from "./api.ts";
import {
  blankPoint,
  draftErrors,
  draftFrom,
  modelKind,
  parseNumber,
  pointText,
  pointTitle,
  readingText,
  toDraft,
  toInput,
  unreadText,
} from "./models.ts";

test("model yalnızca okunabilen protokollerde vardır, SNMP sürümleri aynı modeli paylaşır", () => {
  assert.equal(modelKind("MODBUS_TCP"), "MODBUS");
  assert.equal(modelKind("SNMP_V1"), "SNMP");
  assert.equal(modelKind("SNMP_V2C"), "SNMP");
  assert.equal(modelKind("PING"), undefined);
});

test("sayı Türkçe yazılır, yazı olduğu gibi kalır", () => {
  const cases: [string, boolean, string][] = [
    ["22.2", true, "22,2"],
    ["230.55104", true, "230,551"],
    ["12345.6", true, "12.345,6"],
    ["-0.0012345", true, "-0,00123"],
    ["0", true, "0"],
    ["18446744073709551615", true, "18.446.744.073.709.551.615"],
    ["7.10", false, "7.10"],
    ["1 gün 02:03:04", false, "1 gün 02:03:04"],
    ["NaN", false, "Sayı değil (NaN)"],
    ["", false, "(boş)"],
  ];
  for (const [value, numeric, shown] of cases) assert.equal(pointText({ value, numeric }), shown);
});

const point = (name: string, failure: PointValue["failure"]): PointValue => ({
  name,
  unit: null,
  value: failure ? null : "1",
  numeric: !failure,
  failure,
  detail: null,
});
test("okunamayan değer listede adıyla ve sebebiyle yazar", () => {
  const device = (values: PointValue[] | null) =>
    ({ target: { protocol: "MODBUS_TCP", port: 502 }, values }) as Device;
  assert.equal(unreadText(device(null)), undefined);
  assert.equal(unreadText(device([point("Güç", null)])), undefined);
  assert.equal(
    unreadText(device([point("Güç", null), point("Nem", "NO_SUCH_POINT")])),
    "Nem: Cihazda bu register yok",
  );
  assert.equal(
    unreadText(device([point("Güç", "BUSY"), point("Nem", "BUSY")])),
    "2 değer okunamıyor",
  );
});

test("çarpan virgülle de noktayla da yazılır", () => {
  assert.equal(parseNumber("0,1"), 0.1);
  assert.equal(parseNumber(" 0.01 "), 0.01);
  assert.equal(parseNumber("-10"), -10);
  assert.equal(parseNumber(""), null);
  for (const wrong of ["on", "1,2,3", "1e5", ",", "0x10"])
    assert.ok(Number.isNaN(parseNumber(wrong)));
});

test("bin mi ondalık mı belli olmayan çarpan kaydedilmez", () => {
  const problem = (scale: string) => {
    const draft = toDraft();
    draft.points[0].scale = scale;
    return draftErrors(draft)["points[0].scale"];
  };
  for (const unclear of ["1.000", "12.500", " 2.540 ", "-1.000"])
    assert.match(problem(unclear), /1000/);
  for (const clear of ["1000", "1,000", "0.001", "0.254", "1.5", "1000.125"])
    assert.equal(problem(clear), undefined, clear);
});

test("çok küçük çarpan forma geri düz yazılır", () => {
  for (const scale of [1e-7, 1.25e-7, 1e-9, 1000, 0.1, -2.5]) {
    const points = [{ name: "Enerji", unit: null, scale, offset: null, snmp: { oid: "1.3" } }];
    const draft = toDraft({ id: 1, name: "Sayaç", kind: "SNMP", points });
    assert.deepEqual(draftErrors(draft), {});
    assert.equal(parseNumber(draft.points[0].scale), scale);
  }
});

test("model forma ve formdan geri aynı kalır", () => {
  const model: DeviceModel = {
    id: 5,
    name: "Sensör",
    kind: "MODBUS",
    points: [
      {
        name: "Sıcaklık",
        unit: "°C",
        scale: 0.1,
        offset: -40.5,
        modbus: {
          registerType: "INPUT_REGISTER",
          registerAddress: 0,
          format: "INT16",
          order: null,
        },
      },
      {
        name: "Kapı",
        unit: null,
        scale: 1,
        offset: 0,
        modbus: { registerType: "COIL", registerAddress: 3, format: "UINT16", order: null },
      },
    ],
  };
  const draft = toDraft(model);
  assert.equal(draft.points[0].scale, "0,1");
  assert.equal(draft.points[0].offset, "-40,5");
  assert.equal(draft.points[1].scale, "");
  assert.equal(draft.points[1].offset, "");
  const { id: _, ...input } = model;
  assert.deepEqual(toInput(draft), {
    ...input,
    points: [model.points[0], { ...model.points[1], scale: null, offset: null }], // boş çarpan 1, ekleme 0 sayılır
  });
});

test("yanlış çarpan satırında söylenir, yeni değer öncekinin tipiyle başlar", () => {
  const draft = toDraft();
  draft.points[0].registerType = "INPUT_REGISTER";
  draft.points[0].format = "FLOAT32";
  draft.points[0].order = "DCBA";
  draft.points.push(blankPoint(draft.points[0]));
  assert.equal(draft.points[1].format, "FLOAT32");
  assert.equal(draft.points[1].order, "DCBA");
  assert.deepEqual(draftErrors(draft), {});
  draft.points[1].scale = "çok";
  draft.points[1].offset = "1.000";
  assert.deepEqual(Object.keys(draftErrors(draft)), ["points[1].scale", "points[1].offset"]);
});

test("register sırası yalnızca 32 bitlik register'da gönderilir", () => {
  const draft = toDraft();
  const sent = () => toInput(draft).points[0].modbus!.order;
  Object.assign(draft.points[0], { order: "CDAB", format: "UINT32" });
  assert.equal(sent(), "CDAB");
  draft.points[0].format = "INT16";
  assert.equal(sent(), null);
  Object.assign(draft.points[0], { format: "UINT32", registerType: "COIL" });
  assert.equal(sent(), null);
});

test("okuma testinde çarpan ve ekleme yazıldıysa hesaplanan sayı görünür", () => {
  const read = { value: "1234.5", type: "FLOAT32" } as ReadOutcome;
  assert.equal(readingText({ read, computed: null }), "1234,5");
  assert.equal(readingText({ read, computed: "23" }), "23");
  assert.equal(readingText({ read, computed: "-1000.25" }), "-1.000,25");
});

test("okuma testinde okunan yer yeni modelin ilk değeri olur", () => {
  const modbus = {
    registerType: "INPUT_REGISTER",
    registerAddress: 108,
    format: "FLOAT32",
    order: "CDAB",
  } as const;
  const draft = draftFrom("Kazan analizörü", { modbus, scale: 0.1, offset: -5 });
  assert.equal(draft.id, undefined);
  assert.deepEqual(toInput(draft), {
    name: "Kazan analizörü",
    kind: "MODBUS",
    points: [{ name: "", unit: null, scale: 0.1, offset: -5, modbus }],
  });

  const snmp = { oid: "1.3.6.1.2.1.1.5.0" };
  assert.deepEqual(toInput(draftFrom("Anahtar", { snmp, scale: null, offset: null })), {
    name: "Anahtar",
    kind: "SNMP",
    points: [{ name: "", unit: null, scale: null, offset: null, snmp }],
  });
});

test("değerin başlığında adı da yazar", () => {
  assert.equal(pointTitle(2, "Akım L1 "), "3. değer: Akım L1");
  assert.equal(pointTitle(0, " "), "1. değer");
});
