import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReadFailure } from "./api.ts";
import { explainRead, valueDetail, valueHint, valueText } from "./reading.ts";

const FAILURES: ReadFailure[] = [
  "NO_SUCH_POINT",
  "UNSUPPORTED_TYPE",
  "REJECTED",
  "BUSY",
  "DEVICE_ERROR",
  "GATEWAY_TARGET",
  "NO_ANSWER",
  "CONNECTION_LOST",
  "NOT_ASKED",
  "PROTOCOL_ERROR",
  "READ_FAILED",
];

test("okunan değer Türkçe yazılır, yazı ve tam sayı aynen kalır", () => {
  assert.equal(valueText({ value: "230.551", type: "FLOAT32" }), "230,551");
  assert.equal(valueText({ value: "NaN", type: "FLOAT32" }), "Sayı değil (NaN)");
  assert.equal(valueText({ value: "-2", type: "INT16" }), "-2");
  assert.equal(valueText({ value: "v1.2", type: "OCTET STRING" }), "v1.2");
  assert.equal(valueText({ value: "", type: "OCTET STRING" }), "(boş)");
});

test("ham değer yalnızca register okurken yazılır", () => {
  assert.equal(valueDetail({ type: "FLOAT32", raw: "4366 8000" }), "FLOAT32, ham değer 4366 8000");
  assert.equal(valueDetail({ type: "TimeTicks", raw: null }), "TimeTicks");
});

test("yanlış tip ihtimali yalnızca 32 bitlik register'da söylenir", () => {
  assert.match(valueHint({ type: "FLOAT32" }) ?? "", /farklı olabilir.*ABCD/);
  assert.equal(valueHint({ type: "UINT16" }), undefined);
  assert.equal(valueHint({ type: "Integer32" }), undefined); // SNMP türünü kendisi söyler
});

test("her okuma hatasının bir açıklaması ve bakılacak yerleri vardır", () => {
  for (const protocol of ["MODBUS_TCP", "SNMP_V2C"] as const)
    for (const failure of FAILURES) {
      if (protocol === "SNMP_V2C" && failure === "UNSUPPORTED_TYPE") continue; // yalnızca Modbus'ta var
      const { title, cause, checks } = explainRead({ protocol, port: 502 }, failure);
      assert.ok(title && cause && checks.length, `${protocol} ${failure}`);
      const other = protocol === "SNMP_V2C" ? /register|holding/i : /OID|community/;
      assert.doesNotMatch([title, cause, ...checks].join(), other, `${protocol} ${failure}`);
    }
});

test("SNMP v1'de bulunamayan OID için sürüm de söylenir", () => {
  const advice = (protocol: "SNMP_V1" | "SNMP_V2C") =>
    explainRead({ protocol, port: 161 }, "NO_SUCH_POINT").checks.join();
  assert.match(advice("SNMP_V1"), /64 bitlik/);
  assert.doesNotMatch(advice("SNMP_V2C"), /64 bitlik/);
});
