/**
 * Doğru ayarı bulma: cihaz cevap vermiyorsa yaygın Modbus portları ve Slave ID'leri sırayla denenir.
 * Sıradaki ayar yalnızca o ana kadarki denemelerden çıkar. Ekrandan bağımsızdır, bu yüzden testi kolaydır.
 */

import type { Device, Reason, Result, Target } from "./api";
import { explain, steps } from "./diagnosis.ts";

export interface Setting {
  port: number;
  unitId: number;
}
export interface Attempt extends Setting {
  result: Result;
}

/**
 * En olası olan başta. 502 standarttır, 1502 ve 6607 bazı güneş invertörlerinin, 5020 simülatörlerin
 * varsayılanıdır, 503 elle verilen ikinci porttur. RTU over TCP ve şifreli portlar burada yoktur,
 * NetWatch o dilleri konuşmaz.
 */
export const COMMON_PORTS = [502, 1502, 6607, 5020, 503];
/**
 * En olası olan başta. 1'den 10'a kadarı hattaki cihazlara sırayla verilir, sondakiler üreticilerin
 * varsayılanlarıdır. 255 ve 0 ağa doğrudan bağlı cihazın kendisidir.
 */
export const COMMON_UNIT_IDS = [1, 255, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 247, 126, 100, 71, 200];
/** Ağ geçidinde 255 çoğu zaman geçidin kendisi, 0 ise "hepiniz" demektir. */
export const maybeGateway = (unitId: number) => unitId === 255 || unitId === 0;
const gatewayLast = (a: number, b: number) => Number(maybeGateway(a)) - Number(maybeGateway(b));

const same = (a: Setting, b: Setting) => a.port === b.port && a.unitId === b.unitId;
/** Kayıtlı olan başta, tekrarsız */
const first = <T>(saved: T, common: T[]) => [saved, ...common.filter((other) => other !== saved)];

/** Hata kodu 4 de o Slave ID'de bir cihaz olduğunu gösterir. */
const answered = ({ result: { reason } }: Attempt) => !reason || reason === "DEVICE_ERROR";
/** Bağlantı hiç kurulamadı */
const NO_LINK: (Reason | null)[] = ["REFUSED", "TIMEOUT", "NO_ROUTE"];
/** Hangi port denense sonuç aynı olur */
const HOPELESS: (Reason | null)[] = ["NAME_NOT_FOUND", "CHECK_FAILED"];
const hopeless = ({ result }: Attempt) => HOPELESS.includes(result.reason);
const noLink = (attempt: Attempt) => hopeless(attempt) || NO_LINK.includes(attempt.result.reason);
/** Tek bağlantı kabul eden cihazın yeri doluysa böyle görünür. */
const turnedAway = (attempt: Attempt) =>
  noLink(attempt) || attempt.result.reason === "CONNECTION_CLOSED";
/**
 * Port açık ve Modbus olabilir. Okunamayan cevabın ayrıntısı yoksa orada başka bir servis vardır,
 * varsa konuşan Modbus'tır ama cevabında başka Slave ID yazmıştır.
 */
const speaks = (attempt: Attempt) =>
  !noLink(attempt) &&
  (attempt.result.reason !== "PROTOCOL_ERROR" || Boolean(attempt.result.detail));
/** Cihazdan hiçbir iz gelmedi */
const vanished = ({ result: { reason, pingReplied } }: Attempt) =>
  (reason === "TIMEOUT" || reason === "NO_ROUTE") && !pingReplied;

/**
 * Arama ne zaman önerilir? Modbus cihazı port ya da Modbus adımında takıldıysa. Hiç ses yoksa da
 * önerilir: güvenlik duvarı ping'i ve yanlış portu sessizce atıyor olabilir. Community bir paroladır,
 * tahmin edilmez, bu yüzden SNMP'de arama yoktur.
 */
export function canSearch(target: Target, last: Result | null): boolean {
  if (target.protocol !== "MODBUS_TCP" || !last?.reason || last.reason === "DEVICE_ERROR")
    return false;
  if (last.reason === "TIMEOUT") return true;
  return steps(target, last).findIndex(({ status }) => status === "fail") > 0;
}

/** Cevap gelen, kayıtlıdan farklı ayarlar */
const others = (saved: Setting, attempts: Attempt[]) =>
  attempts.filter((attempt) => answered(attempt) && !same(attempt, saved));

/** Kayıtlı ayar arama sırasında cevap verdi, değiştirilecek bir şey yok. */
export const savedWorks = (saved: Setting, attempts: Attempt[]) =>
  attempts.some((attempt) => same(attempt, saved) && answered(attempt));

/** Son soru bir kez daha sorulacak mı? Konuşan port birden geri çevirdiyse yeri dolmuş olabilir. */
function repeats(attempts: Attempt[]): boolean {
  const last = attempts.at(-1)!;
  const before = attempts.slice(0, -1).filter(({ port }) => port === last.port);
  return turnedAway(last) && !before.every(turnedAway) && !same(before.at(-1)!, last);
}

/** Bu portta bağlantı kuruluyordu ya da en azından ses geliyordu, artık gelmiyor. */
function dropped(attempts: Attempt[]): boolean {
  const last = attempts.at(-1)!;
  const here = attempts.filter(({ port }) => port === last.port);
  return here.some(speaks) ? noLink(last) : vanished(last) && !here.every(vanished);
}

/**
 * İlk cevaptan sonra kayıtlı ayar yeniden soruldu ve yine cevap vermedi mi? Kayıtlı port konuşuyorsa
 * bağlantının kurulamaması bir şey göstermez.
 */
function confirmed(saved: Setting, attempts: Attempt[]): boolean {
  const settled = repeats(attempts) ? attempts.slice(0, -1) : attempts;
  const i = settled.findIndex((attempt) => answered(attempt) && !same(attempt, saved));
  const portSpeaks = settled.some((attempt) => attempt.port === saved.port && speaks(attempt));
  const silent = (a: Attempt) => !answered(a) && !hopeless(a) && !(portSpeaks && noLink(a));
  return i >= 0 && settled.slice(i + 1).some((a) => same(a, saved) && silent(a));
}

/** Önerilecek ayarlar. Kayıtlı ayar hâlâ susuyorsa vardır. Geçidin kendisi olabilecekler sondadır. */
export const suggestions = (saved: Setting, attempts: Attempt[]) =>
  attempts.length && !savedWorks(saved, attempts) && confirmed(saved, attempts)
    ? others(saved, attempts).toSorted((a, b) => gatewayLast(a.unitId, b.unitId))
    : [];

/**
 * Sıradaki ayar. Yoksa arama bitmiştir.
 *
 * Önce kayıtlı port, sonra yaygın portlar kayıtlı Slave ID ile denenir. Cevap gelirse yalnızca port
 * yanlıştır. Port açık ama cevap yoksa orada yaygın Slave ID'lerin hepsine bakılır: ağ geçidinin
 * arkasında birden çok cihaz olabilir.
 *
 * İlk cevaptan sonra ve hiç cevap yoksa en sonda kayıtlı ayar bir daha sorulur. Kısa süre susup
 * dönen cihazın doğru ayarı böylece değiştirilmez.
 */
export function nextSetting(saved: Setting, attempts: Attempt[]): Setting | undefined {
  const last = attempts.at(-1);
  if (!last) return saved;
  if (hopeless(last) || savedWorks(saved, attempts)) return undefined;
  if (repeats(attempts)) return last;
  if (dropped(attempts)) return undefined;
  if (others(saved, attempts).length && !confirmed(saved, attempts)) return saved;

  const ports = first(saved.port, COMMON_PORTS);
  const on = (port: number) => attempts.filter((attempt) => attempt.port === port);
  const once = (attempt: Attempt) => attempts.filter((a) => same(a, attempt)).length === 1;
  for (const port of ports) {
    const here = on(port);
    if (!here.length) return { port, unitId: saved.unitId };
    if (here.some((a) => answered(a) && a.unitId === saved.unitId)) return undefined;
    if (!here.some(speaks)) continue;
    const gateway = here.some(({ result }) => result.reason === "GATEWAY_TARGET");
    const ids = gateway ? COMMON_UNIT_IDS.toSorted(gatewayLast) : COMMON_UNIT_IDS;
    const unitId = ids.find((id) => !here.some((a) => a.unitId === id));
    if (unitId !== undefined) return { port, unitId };
    // Yer başta doluydu, sonra boşaldı: geri çevrilenlere bir daha bakılır
    const early = here.find((a) => turnedAway(a) && once(a));
    if (early && !here.every(turnedAway)) return early;
    if (here.some(answered)) return undefined;
  }
  if (attempts.some((attempt) => same(attempt, saved) && once(attempt))) return saved;
  // Cihaz arama sırasında açıldıysa o susarken sorulan portlara da bir daha bakılır
  if (attempts.every(vanished)) return undefined;
  const missed = ports.find((port) => on(port).length === 1 && on(port).every(vanished));
  return missed === undefined ? undefined : { port: missed, unitId: saved.unitId };
}

/** Ağ geçidi cevap vermeyen cihazı arkada bu kadar bekleyebilir. */
const BUSY_MS = 3000;
/**
 * Bir cevap en çok ne kadar beklenir? Kısa beklenirse ağ geçidi hâlâ meşgulken sıradaki soru gider,
 * o da aynı hattaki sağlam cihazın kontrolü de cevapsız kalır.
 */
export const patience = (timeoutMs: number) => Math.max(timeoutMs, BUSY_MS);
/** Sorular arası. Yeniden sorulan ayardan önce daha uzundur, cihazın yeri boşalsın. */
export const pauseBefore = (next: Setting, attempts: Attempt[]) =>
  attempts.some((attempt) => same(attempt, next)) ? BUSY_MS : 500;

/** Tek açık portu olan cihazda arama en çok kaç dakika sürer? */
export const searchMinutes = (timeoutMs: number) =>
  Math.ceil(
    ((COMMON_PORTS.length + COMMON_UNIT_IDS.length + 3) * (patience(timeoutMs) + 500)) / 60_000,
  );

/** Düğmenin adı ne değişeceğini açıkça söyler, basmak onaylamaktır. */
export function changeLabel(saved: Setting, { port, unitId }: Setting): string {
  if (unitId === saved.unitId) return `Portu ${port} yap`;
  if (port === saved.port) return `Slave ID'yi ${unitId} yap`;
  return `Portu ${port}, Slave ID'yi ${unitId} yap`;
}

/** Aynı ayarı kullanan başka kayıt. Varsa cevap veren büyük ihtimalle o cihazdır. */
export const usedBy = (devices: Device[], { id, target }: Device, { port, unitId }: Setting) =>
  devices.find(
    (other) =>
      other.id !== id &&
      other.target.protocol === "MODBUS_TCP" &&
      other.target.address.toLowerCase() === target.address.toLowerCase() &&
      other.target.port === port &&
      other.target.unitId === unitId,
  );

/** 1, 2, 3, 7 → "1-3, 7" */
function ranges(numbers: number[]): string {
  const runs: number[][] = [];
  for (const n of [...new Set(numbers)].toSorted((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && n === run.at(-1)! + 1) run.push(n);
    else runs.push([n]);
  }
  return runs
    .map((run) => (run.length > 2 ? `${run[0]}-${run.at(-1)}` : run.join(", ")))
    .join(", ");
}

/** Bakılan her port için bir satır. Hiçbir şey bulunmasa da nelerin elendiği bellidir. */
export function tried(attempts: Attempt[]): string[] {
  return [...new Set(attempts.map(({ port }) => port))].map((port) => {
    const here = attempts.filter((attempt) => attempt.port === port);
    if (!here.some(speaks)) return `Port ${port}: ${closedText(here.at(-1)!)}`;
    const ids = (which: Attempt[]) => ranges(which.map(({ unitId }) => unitId));
    const speaking = here.filter(answered);
    const silent = here.filter(
      (a) => !answered(a) && !noLink(a) && !speaking.some((b) => same(a, b)),
    );
    return [
      `Port ${port}: açık`,
      speaking.length && `cevap veren Slave ID ${ids(speaking)}`,
      silent.length && `cevapsız Slave ID ${ids(silent)}`,
    ]
      .filter(Boolean)
      .join("; ");
  });
}
function closedText(attempt: Attempt): string {
  if (hopeless(attempt)) return "bakılamadı";
  if (attempt.result.reason === "REFUSED") return "kapalı";
  return attempt.result.reason === "PROTOCOL_ERROR"
    ? "büyük ihtimalle başka bir servis var"
    : "cevap yok";
}

/** Cihaz cevap verdi ama kendi bekleme süresinden geç */
export const late = ({ result: { latencyMs } }: Attempt, timeoutMs: number) =>
  latencyMs !== null && latencyMs > timeoutMs;

/** Cevap gelmesi doğru cihaz olduğunu kanıtlamaz. Öneri göründüğü sürece bu da görünür. */
export const WHOSE = "Cevap veren senin cihazın mı, etiketinden ya da belgesinden kontrol et.";

/** Arama kendiliğinden bitince söylenen. worked: cihaz kayıtlı ayarıyla daha önce cevap verdi. */
export function conclusion(
  saved: Setting,
  attempts: Attempt[],
  timeoutMs: number,
  worked = false,
): string {
  if (savedWorks(saved, attempts))
    return attempts.some((attempt) => same(attempt, saved) && late(attempt, timeoutMs))
      ? "Cihaz kayıtlı ayarıyla cevap veriyor ama geç. Düzenle'ye bas, Diğer ayarlar'da bekleme süresini artır."
      : "Cihaz şimdi kayıtlı ayarıyla cevap verdi. Ayarı değiştirmene gerek yok.";

  const found = suggestions(saved, attempts);
  const failed = attempts.find(hopeless);
  const why = failed && explain({ protocol: "MODBUS_TCP", port: failed.port }, failed.result);
  if (found.length) {
    const shared = found.length > 1 || attempts.some((a) => a.result.reason === "GATEWAY_TARGET");
    const full = attempts.findLast((a) => same(a, saved))?.result.reason === "CONNECTION_CLOSED";
    return [
      `${found.length === 1 ? "Bu ayarla" : `${found.length} ayarla`} cevap geldi.`,
      WHOSE,
      shared && "Kayıtlı ayar doğru olup cihaz kapalı ya da kablosu çıkmış da olabilir.",
      full &&
        "Kayıtlı ayarda cihaz bağlantıyı kapattı. Yeri dolu olabilir, o ayar doğru da olabilir.",
      why && `Kalan ayarlara bakılamadı: ${why.title}.`,
      !why && dropped(attempts) && "Arama sürerken cihazın sesi kesildi, eksik kalan olabilir.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (why) return `Arama yarıda kaldı. ${why.title}. ${why.cause}`;
  if (dropped(attempts)) return "Arama sürerken cihazın sesi kesildi. Biraz sonra yeniden dene.";
  if (attempts.every(vanished))
    return "Hiçbir porttan ses gelmedi. Sorun büyük ihtimalle ayarda değil, cihazda ya da ağda.";
  if (worked)
    return "Yaygın ayarların hiçbirinde cevap yok. Cihaz kayıtlı ayarıyla daha önce cevap verdi, sorun büyük ihtimalle ayarda değil.";
  const modbus = attempts.some(
    ({ result }) => result.reason === "PROTOCOL_ERROR" && result.detail, // Modbus konuşan bir şey var
  );
  return (
    "Yaygın ayarların hiçbirinde cevap yok. Portu ve Slave ID'yi cihazın ekranından ya da belgesinden öğren." +
    (modbus ? "" : " Cihazın ayarında Modbus TCP kapalı da olabilir.")
  );
}
