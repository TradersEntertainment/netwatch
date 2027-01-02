import assert from "node:assert/strict";
import { test } from "node:test";
import type { Protocol, ReadFailure, Reason } from "./api.ts";
import { explain, PROTOCOL_LABEL, readSteps, steps } from "./diagnosis.ts";

const REASONS: Reason[] = [
  "NAME_NOT_FOUND",
  "NO_ROUTE",
  "TIMEOUT",
  "REFUSED",
  "NO_RESPONSE",
  "CONNECTION_CLOSED",
  "PROTOCOL_ERROR",
  "GATEWAY_TARGET",
  "DEVICE_ERROR",
  "COMMUNITY_UNREADABLE",
  "CHECK_FAILED",
];

function path(protocol: Protocol, reason: Reason | null, pingReplied: boolean | null = null) {
  return steps({ protocol, port: 502 }, { reason, pingReplied })
    .map(({ label, status }) => `${label}:${status}`)
    .join(" ");
}

test("cevap veren cihazda bütün adımlar yeşildir", () => {
  assert.equal(path("PING", null), "Ağ:ok");
  assert.equal(path("TCP", null), "Ağ:ok Port 502:ok");
  assert.equal(path("MODBUS_TCP", null), "Ağ:ok Port 502:ok Modbus:ok");
  assert.equal(path("SNMP_V2C", null), "Ağ:ok SNMP 502:ok");
});

test("takılan adımdan sonrasına bakılmamıştır", () => {
  assert.equal(path("MODBUS_TCP", "NO_ROUTE"), "Ağ:fail Port 502:waiting Modbus:waiting");
  assert.equal(path("MODBUS_TCP", "REFUSED"), "Ağ:ok Port 502:fail Modbus:waiting");
  assert.equal(path("MODBUS_TCP", "NO_RESPONSE"), "Ağ:ok Port 502:ok Modbus:fail");
  assert.equal(path("MODBUS_TCP", "GATEWAY_TARGET"), "Ağ:ok Port 502:ok Modbus:fail");
});

test("sessiz cihazda takılan yeri ping söyler", () => {
  assert.equal(path("TCP", "TIMEOUT", true), "Ağ:ok Port 502:fail");
  assert.equal(path("TCP", "TIMEOUT", false), "Ağ:fail Port 502:waiting");
  assert.equal(path("TCP", "NO_ROUTE", true), "Ağ:ok Port 502:fail");
  assert.equal(path("SNMP_V2C", "TIMEOUT", true), "Ağ:ok SNMP 502:fail");
  assert.equal(path("SNMP_V2C", "REFUSED"), "Ağ:ok SNMP 502:fail");
});

test("kontrol hiç yapılamadıysa hiçbir adım suçlanmaz", () => {
  assert.equal(path("TCP", "CHECK_FAILED"), "Ağ:waiting Port 502:waiting");
  assert.equal(path("SNMP_V2C", "COMMUNITY_UNREADABLE"), "Ağ:waiting SNMP 502:waiting");
  assert.deepEqual(steps({ protocol: "PING", port: null }, null), [
    { label: "Ağ", status: "waiting" },
  ]);
});

test("okuma testinde yolun sonuna değer okuma eklenir", () => {
  const last = (reason: Reason | null, read: { failure: ReadFailure | null } | null) =>
    readSteps({ protocol: "MODBUS_TCP", port: 502 }, { reason, pingReplied: null }, read)
      .map(({ status }) => status)
      .join(" ");
  assert.equal(last(null, { failure: null }), "ok ok ok ok");
  assert.equal(last(null, { failure: "NO_SUCH_POINT" }), "ok ok ok fail");
  assert.equal(last(null, { failure: "READ_FAILED" }), "ok ok ok waiting"); // cihaz suçlanmaz
  assert.equal(last("NO_RESPONSE", null), "ok ok fail waiting"); // okumaya geçilmedi
});

test("her sebebin bir açıklaması ve bakılacak yerleri vardır", () => {
  for (const reason of REASONS) {
    for (const protocol of Object.keys(PROTOCOL_LABEL) as Protocol[]) {
      const text = explain({ protocol, port: 502 }, { reason, pingReplied: null });
      assert.ok(text.title && text.cause && text.checks.length, `${protocol} ${reason}`);
    }
  }
});

test("yalnızca sorulan şeyin cevabı söylenir", () => {
  const title = (protocol: Protocol) =>
    explain({ protocol, port: 80 }, { reason: null, pingReplied: null }).title;
  assert.equal(title("PING"), "Ping'e cevap veriyor");
  assert.equal(title("TCP"), "Port 80 açık");
  assert.equal(title("MODBUS_TCP"), "Cihaz cevap veriyor");
  assert.equal(title("SNMP_V1"), "Cihaz cevap veriyor");
});

const advice = (
  protocol: Protocol,
  reason: Reason,
  worked: boolean,
  pingReplied: boolean | null = null,
) => explain({ protocol, port: 502 }, { reason, pingReplied }, worked);

test("bu ayarla daha önce cevap veren cihazda ayar suçlanmaz", () => {
  assert.match(advice("MODBUS_TCP", "NO_RESPONSE", false).cause, /yeni eklendiyse .* Slave ID/);
  assert.match(advice("MODBUS_TCP", "NO_RESPONSE", true).cause, /daha önce cevap verdi/);
  assert.match(advice("TCP", "REFUSED", false).cause, /dinleyen bir servis yok/);
  assert.match(advice("TCP", "REFUSED", true).cause, /daha önce açıktı/);
  assert.match(advice("SNMP_V2C", "TIMEOUT", false, true).cause, /yeni eklendiyse .* uyuşmuyor/);
  assert.match(advice("SNMP_V2C", "TIMEOUT", true, true).cause, /daha önce cevap verdi/);
  assert.match(advice("PING", "TIMEOUT", false, false).checks[0], /^IP adresi doğru mu/);
  assert.match(advice("PING", "TIMEOUT", true, false).checks[0], /^Cihaz açık mı/);
  for (const protocol of Object.keys(PROTOCOL_LABEL) as Protocol[])
    for (const reason of REASONS)
      for (const pingReplied of [true, false]) {
        const { cause, checks } = advice(protocol, reason, true, pingReplied);
        assert.doesNotMatch([cause, ...checks].join(), /doğru mu|Slave ID yanlış/, reason);
      }
});

test("Modbus konuşan ama başkasının cevabını gönderen porta başka servis denmez", () => {
  const answer = (detail: string | null) =>
    explain(
      { protocol: "MODBUS_TCP", port: 502 },
      { reason: "PROTOCOL_ERROR", pingReplied: null, detail },
    );
  assert.match(answer(null).title, /Modbus değil/);
  assert.equal(answer(null).fix, "port");
  assert.match(answer("Cevap sorulan soruya ait değil").title, /soruya uymuyor/);
  assert.equal(answer("Cevap sorulan soruya ait değil").fix, "unitId");
});

test("büyük ihtimalle yanlış yazılan ayar bellidir", () => {
  const FIX: Record<Reason, string | undefined> = {
    NAME_NOT_FOUND: "address",
    NO_ROUTE: "address",
    TIMEOUT: "address",
    REFUSED: "port",
    NO_RESPONSE: "unitId",
    CONNECTION_CLOSED: undefined,
    PROTOCOL_ERROR: "port",
    GATEWAY_TARGET: "unitId",
    DEVICE_ERROR: undefined,
    COMMUNITY_UNREADABLE: "community",
    CHECK_FAILED: undefined,
  };
  for (const reason of REASONS) {
    assert.equal(advice("MODBUS_TCP", reason, false).fix, FIX[reason], reason);
    assert.equal(advice("MODBUS_TCP", reason, true).fix, undefined, reason);
  }
  assert.equal(advice("SNMP_V2C", "TIMEOUT", false, true).fix, "community");
  assert.equal(advice("SNMP_V2C", "TIMEOUT", true, true).fix, undefined);
  assert.equal(advice("TCP", "TIMEOUT", false, true).fix, undefined); // güvenlik duvarı
  assert.equal(advice("TCP", "NO_ROUTE", false, true).fix, undefined);
});

test("bakılacak yerler soru olarak yazılır", () => {
  /** Soru olamayan öğütler: yeniden başlatma, meşgul cihaz, IP ile deneme, NetWatch'ın hataları */
  const ADVICE = /sahadakilere sor|birkaç dakika sonra|yazmayı dene|haber ver|yeniden yaz/;
  for (const protocol of Object.keys(PROTOCOL_LABEL) as Protocol[])
    for (const reason of REASONS)
      for (const worked of [true, false])
        for (const pingReplied of [true, false])
          for (const check of advice(protocol, reason, worked, pingReplied).checks)
            assert.ok(check.includes("?") || ADVICE.test(check), check);
});

test("sessizlikte sebep kesin söylenmez, ping sonucu açıklamayı değiştirir", () => {
  const silent = (protocol: Protocol, pingReplied: boolean | null) =>
    explain({ protocol, port: 502 }, { reason: "TIMEOUT", pingReplied });
  assert.match(silent("MODBUS_TCP", true).cause, /Büyük ihtimalle bir güvenlik duvarı/);
  assert.match(silent("SNMP_V2C", true).checks[0], /Community/);
  assert.match(silent("SNMP_V2C", true).checks.join(), /Port doğru mu/);
  assert.match(silent("SNMP_V2C", true).checks.join(), /SNMP v2c açık mı\? .* yalnızca SNMP v1/);
  assert.match(silent("SNMP_V1", true).checks.join(), /SNMP v1 açık mı\? .* yalnızca SNMP v2c/);
  assert.match(silent("TCP", false).cause, /Ping'e cevap gelmedi.*olabilir/);
  assert.doesNotMatch(silent("TCP", null).cause, /Ping/);
});
