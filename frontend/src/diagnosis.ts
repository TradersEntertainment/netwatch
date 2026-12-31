/**
 * Eklenen cihaz neden okunamıyor? Sebep kodunu adım adım teşhise çevirir: hangi adımda takıldı,
 * büyük ihtimalle neden, nelere bakmalı?
 * Ekrandan bağımsızdır, bu yüzden testi kolaydır.
 */

import type { Protocol, ReadOutcome, Reason, Result, Target } from "./api";

export const PROTOCOL_LABEL: Record<Protocol, string> = {
  PING: "Ping",
  TCP: "TCP",
  MODBUS_TCP: "Modbus TCP",
  SNMP_V1: "SNMP v1",
  SNMP_V2C: "SNMP v2c",
};
export const isSnmp = (protocol: Protocol) => protocol === "SNMP_V1" || protocol === "SNMP_V2C";

export type StepStatus = "ok" | "fail" | "waiting";
export interface Step {
  label: string;
  status: StepStatus;
}

export interface Diagnosis {
  title: string;
  /** Testin gösterdiği ve büyük ihtimalle ne anlama geldiği. Kanıtlanmayan şey kesin söylenmez. */
  cause: string;
  /** Nelere bakmalı? En olası olan başta. */
  checks: string[];
  /** Büyük ihtimalle yanlış yazılan ayar. Bu ayarla cevap vermiş cihazda boştur. */
  fix?: "address" | "port" | "unitId" | "community";
}

type Outcome = Pick<Result, "reason" | "pingReplied"> & Partial<Pick<Result, "detail">>;
type Endpoint = Pick<Target, "protocol" | "port">;

/** Sırayla bakılan adımlar. SNMP'de port ayrı denenemez, UDP'de bağlantı kurulmaz. */
function stepLabels({ protocol, port }: Endpoint): string[] {
  switch (protocol) {
    case "PING":
      return ["Ağ"];
    case "TCP":
      return ["Ağ", `Port ${port}`];
    case "MODBUS_TCP":
      return ["Ağ", `Port ${port}`, "Modbus"];
    case "SNMP_V1":
    case "SNMP_V2C":
      return ["Ağ", `SNMP ${port}`];
  }
}

/** Kaçıncı adımda takıldı? 0 ağ, 1 port, 2 protokol. */
export function failedStep({ reason, pingReplied }: Outcome): number {
  switch (reason) {
    case "NAME_NOT_FOUND":
      return 0;
    case "NO_ROUTE":
    case "TIMEOUT":
      return pingReplied ? 1 : 0;
    case "REFUSED":
      return 1;
    default:
      return 2;
  }
}

/** İlk hatada durulur, sonraki adımlara bakılmamıştır. */
export function steps(target: Endpoint, result: Outcome | null): Step[] {
  const labels = stepLabels(target);
  const unknown =
    !result || result.reason === "CHECK_FAILED" || result.reason === "COMMUNITY_UNREADABLE";
  const failed =
    unknown || !result.reason ? labels.length : Math.min(failedStep(result), labels.length - 1);
  return labels.map((label, i) => ({
    label,
    status: unknown || i > failed ? "waiting" : i === failed ? "fail" : "ok",
  }));
}

/** Erişim adımları ve sonunda değer okuma. read boşsa okumaya geçilmemiştir. */
export function readSteps(
  target: Endpoint,
  access: Outcome | null,
  read: Pick<ReadOutcome, "failure"> | null,
): Step[] {
  const status = !read || read.failure === "READ_FAILED" ? "waiting" : read.failure ? "fail" : "ok";
  return [...steps(target, access), { label: "Değer okuma", status }];
}

const IS_IT_ON = "Cihaz açık mı, ağ kablosu takılı mı?";
const IS_IT_THERE = ["IP adresi doğru mu?", IS_IT_ON];
export const CAN_WE_REACH = "NetWatch'ın çalıştığı bilgisayar bu ağa erişebiliyor mu?";
const IS_IT_BLOCKED = "Güvenlik duvarı bu adrese izin veriyor mu?";
/** Ping'e gelen cevap yalnızca bu adreste bir şey olduğunu gösterir. */
const IS_IT_THE_ONE = "IP adresi doğru mu? Bu adreste başka bir cihaz olabilir.";
const IS_IT_STILL_THE_ONE =
  "Cihazın IP adresi değişmiş olabilir mi? Bu adreste başka bir cihaz olabilir.";
const DID_IT_CHANGE = "Cihazın ayarı yakın zamanda değişti mi?";
export const IS_THERE_A_NEW_RULE = "Güvenlik duvarına yeni kural eklendi mi?";
const DOES_IT_ACCEPT_US = [
  "Cihazın izinli adres listesinde bu bilgisayar var mı?",
  "Cihaza başka programlar da bağlı mı? Bağlantı sınırı dolmuş olabilir.",
];
const TRY_THE_IP = "Ad yerine cihazın IP adresini yazmayı dene.";
/** Yeniden başlatmak üretimi durdurabilir. */
const RESTART = "Cihaz takılmış olabilir. Yeniden başlatmadan önce sahadakilere sor.";

/** worked: cihaz bu ayarla daha önce cevap verdi. O zaman ayar suçlanmaz, ne değiştiği sorulur. */
export function explain(target: Endpoint, result: Outcome, worked = false): Diagnosis {
  const diagnosis = describe(target, result);
  return worked
    ? { ...diagnosis, ...sinceItWorked(target, result) }
    : { ...diagnosis, fix: suspect(target, result) };
}

function describe(
  { protocol, port }: Endpoint,
  { reason, pingReplied, detail }: Outcome,
): Diagnosis {
  switch (reason) {
    case null:
      return { title: answerTitle(protocol, port), cause: "", checks: [] };
    case "TIMEOUT":
      return silent(protocol, port, pingReplied);
    case "REFUSED": {
      const firewall = `Güvenlik duvarı ${port} portuna izin veriyor mu?`;
      return {
        title: "Ağ tamam ama port kapalı",
        cause: "Bağlantı reddedildi. Büyük ihtimalle bu portu dinleyen bir servis yok.",
        checks:
          protocol === "MODBUS_TCP"
            ? [
                "Port doğru mu? Modbus'ta genelde 502'dir.",
                IS_IT_THE_ONE,
                "Cihazın ayarında Modbus TCP açık mı?",
                firewall,
              ]
            : isSnmp(protocol)
              ? [
                  "Port doğru mu? SNMP'de genelde 161'dir.",
                  IS_IT_THE_ONE,
                  "Cihazın ayarında SNMP açık mı?",
                  firewall,
                ]
              : ["Port doğru mu?", IS_IT_THE_ONE, "Cihazdaki servis çalışıyor mu?", firewall],
      };
    }
    case "NO_ROUTE":
      if (pingReplied)
        return {
          title: "Ağ tamam ama port engelleniyor",
          cause:
            "Ping'e cevap geldi, porta giden istek geri çevrildi. Büyük ihtimalle bir güvenlik duvarı engelliyor.",
          checks: [
            `Güvenlik duvarı ${port} portuna izin veriyor mu?`,
            "Port doğru mu?",
            IS_IT_THE_ONE,
          ],
        };
      return DIAGNOSES[reason];
    case "PROTOCOL_ERROR":
      if (mismatched({ reason, detail }))
        return {
          title: "Gelen cevap soruya uymuyor",
          cause: "Port Modbus konuşuyor. Büyük ihtimalle cevapta başka bir Slave ID yazıyor.",
          checks: ["Slave ID doğru mu?", IS_IT_THE_ONE],
        };
      return DIAGNOSES[reason];
    default:
      return DIAGNOSES[reason];
  }
}

/** Ayrıntı yalnızca cevap Modbus olup sorulana uymayınca yazar, başka servisin cevabında boştur. */
const mismatched = ({ reason, detail }: Pick<Outcome, "reason" | "detail">) =>
  reason === "PROTOCOL_ERROR" && Boolean(detail);

/** Cevap yalnızca sorulan şeyi kanıtlar: port açıksa cihaz doğru çalışıyor demek değildir. */
function answerTitle(protocol: Protocol, port: number | null): string {
  if (protocol === "PING") return "Ping'e cevap veriyor";
  return protocol === "TCP" ? `Port ${port} açık` : "Cihaz cevap veriyor";
}

/** Sessizlik tek başına sebebi kanıtlamaz: kapalı cihaz da güvenlik duvarı da aynı görünür. */
function silent(protocol: Protocol, port: number | null, pingReplied: boolean | null): Diagnosis {
  if (!pingReplied)
    return {
      title: "Cihazdan hiç cevap yok",
      cause:
        (protocol === "PING" || pingReplied === false ? "Ping'e cevap gelmedi. " : "") +
        "Cihaz kapalı, ağdan kopuk ya da güvenlik duvarının arkasında olabilir.",
      checks: [...IS_IT_THERE, CAN_WE_REACH, IS_IT_BLOCKED],
    };
  if (isSnmp(protocol))
    return {
      title: "Ağ tamam ama SNMP cevap vermiyor",
      cause:
        "Cihaz yeni eklendiyse büyük ihtimalle SNMP ayarı uyuşmuyor. Yanlış community, yanlış sürüm, kapalı SNMP ve güvenlik duvarı dışarıdan aynı görünür.",
      checks: [
        "Community doğru mu? Büyük küçük harf fark eder.",
        `Cihazda ${PROTOCOL_LABEL[protocol]} açık mı? Bazı cihazlar yalnızca ${PROTOCOL_LABEL[protocol === "SNMP_V1" ? "SNMP_V2C" : "SNMP_V1"]} konuşur.`,
        "Cihaz bu bilgisayardan gelen soruya izin veriyor mu?",
        `Güvenlik duvarı UDP ${port} portuna izin veriyor mu?`,
        "Port doğru mu? SNMP'de genelde 161'dir. IP adresi başka bir cihazın olabilir.",
      ],
    };
  return {
    title: "Ağ tamam ama port cevap vermiyor",
    cause: "Büyük ihtimalle bir güvenlik duvarı bu portu engelliyor.",
    checks: [
      `Güvenlik duvarı TCP ${port} portuna izin veriyor mu?`,
      "Port doğru mu?",
      IS_IT_THE_ONE,
    ],
  };
}

/** Bu ayarla daha önce cevap vermiş cihazda değişen sözler */
function sinceItWorked(
  { protocol, port }: Endpoint,
  { reason, pingReplied }: Outcome,
): Partial<Diagnosis> {
  switch (reason) {
    case "NAME_NOT_FOUND":
      return { checks: ["Cihazın ağdaki adı değişmiş olabilir mi?", TRY_THE_IP] };
    case "TIMEOUT":
    case "NO_ROUTE":
      if (!pingReplied)
        return {
          checks: [
            IS_IT_ON,
            "Cihazın IP adresi değişmiş olabilir mi?",
            CAN_WE_REACH,
            IS_IT_BLOCKED,
          ],
        };
      if (reason === "NO_ROUTE" || !isSnmp(protocol))
        return { checks: [IS_THERE_A_NEW_RULE, DID_IT_CHANGE, IS_IT_STILL_THE_ONE] };
      return {
        cause:
          "Cihaz bu ayarla daha önce cevap verdi. SNMP kapatılmış, community değişmiş ya da araya güvenlik duvarı girmiş olabilir.",
        checks: [
          "Cihazın SNMP ayarı yakın zamanda değişti mi?",
          `Güvenlik duvarı UDP ${port} portuna izin veriyor mu?`,
          "Cihaz meşgul olabilir, birkaç dakika sonra yeniden bak.",
        ],
      };
    case "REFUSED":
      return {
        cause:
          "Bağlantı reddedildi. Bu port daha önce açıktı, büyük ihtimalle cihazdaki servis durdu.",
        checks: [
          "Cihaz yeni mi açıldı? Servis birazdan gelebilir.",
          DID_IT_CHANGE,
          IS_THERE_A_NEW_RULE,
        ],
      };
    case "NO_RESPONSE":
      return {
        cause: "Bağlantı kuruldu, soru cevapsız kaldı. Cihaz bu ayarla daha önce cevap verdi.",
        checks: [
          "Cihazın ekranında hata var mı?",
          "Cihaza başka programlar da soru soruyor mu? Hat meşgul olabilir.",
          DID_IT_CHANGE,
          RESTART,
        ],
      };
    case "CONNECTION_CLOSED":
      return { checks: [...DOES_IT_ACCEPT_US, DID_IT_CHANGE] };
    case "PROTOCOL_ERROR":
      return { checks: [DID_IT_CHANGE, IS_IT_STILL_THE_ONE] };
    case "GATEWAY_TARGET":
      return {
        checks: ["Arkadaki cihaz açık mı?", "Geçit ile cihaz arasındaki kablo takılı mı?"],
      };
    default:
      return {};
  }
}

/** Büyük ihtimalle yanlış yazılan ayar */
function suspect(
  { protocol }: Endpoint,
  { reason, pingReplied, detail }: Outcome,
): Diagnosis["fix"] {
  switch (reason) {
    case "NAME_NOT_FOUND":
      return "address";
    case "NO_ROUTE":
    case "TIMEOUT":
      if (!pingReplied) return "address";
      return reason === "TIMEOUT" && isSnmp(protocol) ? "community" : undefined;
    case "REFUSED":
      return "port";
    case "PROTOCOL_ERROR":
      return mismatched({ reason, detail }) ? "unitId" : "port";
    case "NO_RESPONSE":
    case "GATEWAY_TARGET":
      return "unitId";
    case "COMMUNITY_UNREADABLE":
      return "community";
    default:
      return undefined;
  }
}

const DIAGNOSES: Record<Exclude<Reason, "TIMEOUT" | "REFUSED">, Diagnosis> = {
  NAME_NOT_FOUND: {
    title: "Bu adda bir makine bulunamadı",
    cause: "Yazılan ad hiçbir adrese karşılık gelmiyor.",
    checks: ["Adın yazımı doğru mu?", TRY_THE_IP],
  },
  NO_ROUTE: {
    title: "Cihaza ulaşılamıyor",
    cause: "Ağ bu adrese ulaşamadığını bildirdi.",
    checks: [...IS_IT_THERE, CAN_WE_REACH],
  },
  NO_RESPONSE: {
    title: "Port açık ama Modbus cevap vermiyor",
    cause:
      "Bağlantı kuruldu, soru cevapsız kaldı. Cihaz yeni eklendiyse büyük ihtimalle Slave ID yanlış.",
    checks: [
      "Slave ID doğru mu?",
      "Cihaz Modbus TCP mi kullanıyor? RTU over TCP ayrı bir ayardır.",
      RESTART,
    ],
  },
  CONNECTION_CLOSED: {
    title: "Cihaz bağlantıyı kapattı",
    cause:
      "Bağlantı kuruldu ama cevap yerine kapandı. Cihaz bu bilgisayarı kabul etmiyor olabilir.",
    checks: [...DOES_IT_ACCEPT_US, "Port doğru mu?"],
  },
  PROTOCOL_ERROR: {
    title: "Cevap geldi ama Modbus değil",
    cause: "Büyük ihtimalle bu portta başka bir servis çalışıyor.",
    checks: ["Port doğru mu?", IS_IT_THE_ONE, "Cihazın protokol ayarı Modbus TCP mi?"],
  },
  GATEWAY_TARGET: {
    title: "Ağ geçidi açık, arkasındaki cihaz cevap vermiyor",
    cause: "Geçit, bu Slave ID'deki cihaza ulaşamadığını bildirdi.",
    checks: ["Slave ID doğru mu?", "Geçit ile cihaz arasındaki kablo takılı mı?"],
  },
  DEVICE_ERROR: {
    title: "Cihaz kendi arızasını bildiriyor",
    cause: "Ağda ve protokolde sorun yok. Cihaz soruyu aldı ama yerine getiremedi.",
    checks: ["Cihazın kendi ekranında ya da kaydında hata var mı?"],
  },
  COMMUNITY_UNREADABLE: {
    title: "Kayıtlı community açılamadı",
    cause:
      "Sorun cihazda değil. NetWatch'ın anahtar dosyası değişmiş ya da silinmiş, bu yüzden cihaza soru sorulamadı.",
    checks: [
      "Cihazı düzenle, community'yi yeniden yaz.",
      "Anahtar dosyasının yedeği var mı? Yerine koyup NetWatch'ı yeniden başlat.",
    ],
  },
  CHECK_FAILED: {
    title: "Kontrol yapılamadı",
    cause: "Sorun cihazda değil, NetWatch'ta.",
    checks: ["NetWatch'ı kuran kişiye haber ver, sebep uygulamanın kaydında yazar."],
  },
};
