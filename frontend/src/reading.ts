/** Okuma testinin metinleri: seçenekler, okunan değerin yazılışı, okunamadıysa teşhis. */

import type {
  Protocol,
  ReadFailure,
  ReadOutcome,
  RegisterOrder,
  RegisterType,
  Target,
  ValueFormat,
} from "./api";
import { explain, isSnmp, type Diagnosis } from "./diagnosis.ts";

export const isReadable = (protocol: Protocol) => protocol === "MODBUS_TCP" || isSnmp(protocol);

/** firstInDocs: cihaz belgelerinin 0 numaralı adrese verdiği ad */
export const REGISTER_TYPES: { value: RegisterType; label: string; firstInDocs: string }[] = [
  { value: "HOLDING_REGISTER", label: "Holding register", firstInDocs: "40001" },
  { value: "INPUT_REGISTER", label: "Input register", firstInDocs: "30001" },
  { value: "COIL", label: "Coil", firstInDocs: "00001" },
  { value: "DISCRETE_INPUT", label: "Discrete input", firstInDocs: "10001" },
];

export const isBit = (type: RegisterType) => type === "COIL" || type === "DISCRETE_INPUT";

const FORMAT_LABEL: Record<ValueFormat, string> = {
  UINT16: "UINT16, eksi olmaz",
  INT16: "INT16, eksi olabilir",
  UINT32: "UINT32, eksi olmaz",
  INT32: "INT32, eksi olabilir",
  FLOAT32: "FLOAT32, ondalıklı",
};
export const FORMATS = Object.entries(FORMAT_LABEL).map(([value, label]) => ({
  value: value as ValueFormat,
  label,
}));

/** Sıra yalnızca iki register'a yazılan sayılarda sorulur. */
export const hasOrder = (type: RegisterType, format: ValueFormat) =>
  !isBit(type) && format.endsWith("32");

export const ORDERS = (["ABCD", "CDAB", "BADC", "DCBA"] satisfies RegisterOrder[]).map((value) => ({
  value,
  label: value,
}));

/** Türkçede nokta binlik ayracıdır: 230.551 yazısı iki yüz otuz bin diye okunabilir. */
export function valueText({ value, type }: Pick<ReadOutcome, "value" | "type">): string {
  if (!value) return "(boş)";
  if (type !== "FLOAT32") return value;
  return value === "NaN" ? "Sayı değil (NaN)" : value.replace(".", ",");
}

/** Okunan sayının yanındaki teknik satır: tipi ve cihazdan gelen ham register'lar */
export function valueDetail({ type, raw }: Pick<ReadOutcome, "type" | "raw">): string {
  return raw ? `${type}, ham değer ${raw}` : (type ?? "");
}

/** 32 bitlik sayılarda yanlış ayar hata vermez, yalnızca saçma bir sayı çıkar. */
export function valueHint({ type }: Pick<ReadOutcome, "type">): string | undefined {
  if (!type?.endsWith("32") || !(type in FORMAT_LABEL)) return undefined;
  return "Sayı saçma görünüyorsa veri tipi, adres ya da register sırası farklı olabilir. Önce sırayı CDAB yapıp yeniden oku.";
}

/** Cihaza erişildi ama değer okunamadı, neden? */
export function explainRead(
  target: Pick<Target, "protocol" | "port">,
  failure: ReadFailure,
): Diagnosis {
  const snmp = isSnmp(target.protocol);
  switch (failure) {
    case "NO_SUCH_POINT":
      return snmp
        ? {
            title: "Cihazda bu OID yok",
            cause: "Cihaz bu OID'yi tanımadığını bildirdi. Büyük ihtimalle OID yanlış ya da eksik.",
            checks: [
              ...(target.protocol === "SNMP_V1"
                ? [
                    "Bu 64 bitlik bir sayaç mı? SNMP v1 onu okuyamaz: v2c seç ya da 32 bitlik OID'yi yaz.",
                  ]
                : []),
              "OID'nin sonu doğru mu? Tek değerler .0 ile biter.",
              "Cihaz bu OID'yi destekliyor mu? Üreticinin MIB dosyasına bak.",
              "Bu community o OID'yi görmeye yetkili mi?",
            ],
          }
        : {
            title: "Cihazda bu register yok",
            cause:
              "Cihaz bu adresi tanımadığını bildirdi. Büyük ihtimalle register adresi, register tipi ya da veri tipi yanlış.",
            checks: [
              "Belgedeki numarayı çevirdin mi? Örneğin 40108, burada Holding register 107'dir.",
              "Register tipi doğru mu? Aynı adres her tipte başka bir yerdir.",
              "Veri tipi 32 bitse 16 bitle dene: ikinci register cihazda olmayabilir.",
              "Slave ID doğru mu?",
            ],
          };
    case "UNSUPPORTED_TYPE":
      return {
        title: "Cihaz bu register tipini desteklemiyor",
        cause: "Cihaz bu okuma komutunu tanımadığını bildirdi.",
        checks: [
          "Belgede bu değer hangi register tipinde yazıyor?",
          "Holding yerine Input'u, Input yerine Holding'i dene.",
        ],
      };
    case "REJECTED":
      return snmp
        ? {
            title: "Cihaz bu OID'yi okutmuyor",
            cause: "Cihaz bu OID için okuma izni olmadığını bildirdi.",
            checks: ["Cihazın SNMP ayarında bu community'nin okuma yetkisi var mı?"],
          }
        : {
            title: "Cihaz soruyu kabul etmedi",
            cause:
              "Cihaz soruyu anladı ama geri çevirdi. Büyük ihtimalle bu adresten bu kadar register okutmuyor.",
            checks: [
              "Veri tipini değiştir: 32 bitse 16 bitle, 16 bitse 32 bitle dene.",
              "Register adresi doğru mu?",
            ],
          };
    case "BUSY":
      return {
        title: "Cihaz şu an meşgul",
        cause: "Cihaz soruyu aldı, sonra tekrar sorulmasını istedi.",
        checks: [
          "Birkaç saniye sonra tekrar dene.",
          "Cihaza aynı anda başka programlar da soru soruyor mu?",
        ],
      };
    case "DEVICE_ERROR":
      return {
        title: "Cihaz okurken hata verdi",
        cause: "Ağda ve protokolde sorun yok. Cihaz soruyu aldı ama yerine getiremedi.",
        checks: [
          "Aynı cihazda başka bir adres okunuyor mu?",
          "Cihazın kendi ekranında ya da kaydında hata var mı?",
        ],
      };
    case "GATEWAY_TARGET":
      return explain(target, { reason: "GATEWAY_TARGET", pingReplied: null });
    case "NO_ANSWER":
      return {
        title: "Cihaz bu soruya cevap vermedi",
        cause:
          "Cihaz az önce cevap veriyordu, okuma sorusu cevapsız kaldı. Bir anlık kopma da olabilir.",
        checks: [
          "Tekrar dene.",
          snmp ? "OID doğru mu?" : "Register adresi ve tipi doğru mu?",
          "Cihaz yavaşsa Düzenle'ye bas, Diğer ayarlar'da bekleme süresini artır.",
        ],
      };
    case "CONNECTION_LOST":
      return {
        title: "Okurken bağlantı koptu",
        cause: "Cihaz az önce cevap veriyordu, okuma sırasında bağlantı kurulamadı ya da kapandı.",
        checks: [
          "Tekrar dene.",
          "Cihaza başka programlar da bağlı mı? Bağlantı sınırı dolmuş olabilir.",
        ],
      };
    case "NOT_ASKED":
      return {
        title: "Sorulmadı",
        cause: "Sıra bu değere gelmeden okuma durduruldu, yoksa cihaz çok uzun beklenirdi.",
        checks: ["Cihaz yavaşsa modelde yalnızca gereken değerleri bırak."],
      };
    case "PROTOCOL_ERROR":
      return {
        title: "Gelen cevap soruya uymuyor",
        cause: "Cihaz istenenden farklı bir cevap yolladı. Yanlış olabileceği için gösterilmiyor.",
        checks: ["Tekrar dene.", "Başka bir adres ya da veri tipi okunuyor mu?"],
      };
    case "READ_FAILED":
      return {
        title: "Okuma yapılamadı",
        cause: "Sorun cihazda değil, NetWatch'ta.",
        checks: ["NetWatch'ı kuran kişiye haber ver, sebep uygulamanın kaydında yazar."],
      };
  }
}
