/** Durum ve metin kuralları. */

import type { Device, Target } from "./api";

export type Status = "down" | "trying" | "unread" | "warn" | "ok" | "unknown" | "paused";

export const STATUS_LABEL: Record<Status, string> = {
  down: "Erişilemiyor",
  trying: "Kontrol başarısız",
  unread: "Değer okunamıyor",
  warn: "Yavaş",
  ok: "Çalışıyor",
  unknown: "Kontrol bekleniyor",
  paused: "İzlenmiyor",
};

/** Kaç başarısız kontrolde "erişilemiyor" denir. Backend'deki FAILURE_LIMIT ile aynı. */
export const FAILURE_LIMIT = 3;

export function deviceStatus(device: Device): Status {
  if (!device.enabled) return "paused";
  if (device.state === "ERISILEMEZ") return "down";
  if (device.state === null) {
    const reason = device.last?.reason;
    return reason && reason !== "CHECK_FAILED" ? "trying" : "unknown"; // NetWatch'ın kendi hatası sayılmaz
  }
  if (device.values?.some(({ failure }) => failure)) return "unread";
  return device.state === "UYARI" ? "warn" : "ok"; // DUZELDI de çalışıyor demektir
}

/** Cevap verdi ama yavaş sınırını aştı. Değeri okunamayan cihaz ayrıca yavaş da olabilir. */
export const isSlow = (device: Device) => device.enabled && device.state === "UYARI";

/** Cihaz şimdiki ayarıyla hiç cevap verdi mi? Verdiyse susunca sebep ayar değildir. */
export const hasAnswered = ({ lastAnsweredAt }: Device) => Boolean(lastAnsweredAt);

/** Ana cümle. */
export function headline(devices: Device[]): { status: Status; text: string } {
  const named = (status: Status) => devices.filter((device) => deviceStatus(device) === status);
  const down = named("down");
  const trying = named("trying");
  const unread = named("unread");
  const warn = named("warn");
  const unknown = named("unknown");
  const watched = devices.length - named("paused").length;
  if (down.length === 1) return { status: "down", text: `${down[0].name}: erişilemiyor` };
  if (down.length) return { status: "down", text: `${down.length} cihaza erişilemiyor` };
  // "Cevap vermedi" denmez: kendi arızasını bildiren cihaz cevap vermiştir
  if (trying.length === 1)
    return { status: "trying", text: `${trying[0].name}: kontrol başarısız` };
  if (trying.length)
    return { status: "trying", text: `${trying.length} cihazda kontrol başarısız` };
  if (unread.length === 1) return { status: "unread", text: `${unread[0].name}: değer okunamıyor` };
  if (unread.length) return { status: "unread", text: `${unread.length} cihazda değer okunamıyor` };
  if (warn.length === 1) return { status: "warn", text: `${warn[0].name} yavaş cevap veriyor` };
  if (warn.length) return { status: "warn", text: `${warn.length} cihaz yavaş cevap veriyor` };
  if (watched === 0) return { status: "paused", text: "İzlenen cihaz yok" };
  if (unknown.length) return { status: "unknown", text: "Kontroller bekleniyor" };
  const all = watched === devices.length;
  if (watched === 1)
    return { status: "ok", text: all ? "Cihaz çalışıyor" : "İzlenen cihaz çalışıyor" };
  return { status: "ok", text: `${all ? "" : "İzlenen "}${watched} cihazın hepsi çalışıyor` };
}

/** Son yenilemede ne oldu? Aynı anda biri kopup biri düzeldiyse kopan söylenir. */
export function statusChange(before: Device[], after: Device[]): "down" | "ok" | undefined {
  const old = new Map(before.map((device) => [device.id, deviceStatus(device)]));
  const known = after
    .filter(({ id }) => old.has(id))
    .map((device) => ({ was: old.get(device.id), is: deviceStatus(device) }));
  if (known.some(({ was, is }) => was !== "down" && is === "down")) return "down";
  if (known.some(({ was, is }) => was === "down" && ["ok", "warn", "unread"].includes(is)))
    return "ok";
  return undefined;
}

export function endpoint({ address, port }: Target): string {
  if (port === null) return address;
  return address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;
}

export function latency(ms: number | null | undefined): string {
  if (ms == null) return "–";
  const digits = ms < 1 ? 2 : ms < 10 ? 1 : 0;
  return `${ms.toLocaleString("tr", { maximumFractionDigits: digits })} ms`;
}

/** Hata bildiren cihaz da cevap vermiştir, bu yüzden "cevap gelmedi" değil "başarısız" denir. */
export function answeredText(answered: number, total: number, slow = 0): string {
  const late = slow ? `, ${slow === total ? "hepsi" : `${slow} tanesi`} yavaş` : "";
  if (total === 1)
    return `Son 1 kontrol ${answered ? "başarılı" : "başarısız"}${slow ? ", yavaş" : ""}`;
  if (answered === total) return `Son ${total} kontrolün hepsi başarılı${late}`;
  if (answered === 0) return `Son ${total} kontrolün hepsi başarısız`;
  return `Son ${total} kontrolden ${total - answered} tanesi başarısız${late}`;
}

const seconds = new Intl.DateTimeFormat("tr", { timeStyle: "medium" });
export const clock = (iso: string) => seconds.format(new Date(iso));

const dayAndClock = new Intl.DateTimeFormat("tr", {
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});
/** Günlerce eski olabilen bir an: bugün değilse günü de yazar. */
export function moment(iso: string, now = new Date()): string {
  const at = new Date(iso);
  return at.toDateString() === now.toDateString() ? clock(iso) : dayAndClock.format(at);
}
