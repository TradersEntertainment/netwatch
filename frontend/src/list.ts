/** Cihaz listesinin düzeni: önce ilgilenilmesi gerekenler, sonra süzgeç ve arama. */

import type { Device } from "./api";
import { ENOUGH, type Common } from "./common.ts";
import { PROTOCOL_LABEL } from "./diagnosis.ts";
import { deviceStatus, endpoint, STATUS_LABEL, type Status } from "./status.ts";

/** Listedeki sıra. Sorunlu olan hep en üstte durur. */
const ORDER: Status[] = ["down", "trying", "unread", "warn", "unknown", "ok", "paused"];

export type Filter = "all" | "care" | "fine";

/** Yavaş, erişilemeyen ya da değeri okunamayan, ya da son kontrolü başarısız olan cihaz */
export function needsCare(device: Device): boolean {
  if (!device.enabled) return false;
  return ["down", "unread", "warn"].includes(deviceStatus(device)) || Boolean(device.last?.reason);
}

/** Cihazın koptuğunun görüldüğü an, cihaz numarasına göre */
export type DropTimes = Map<number, number>;

/** Panel açıkken çalışır hâlden kopanlar. Hiç cevap vermemiş cihaz kopmuş sayılmaz. */
export function dropTimes(
  known: DropTimes,
  before: Device[],
  after: Device[],
  now: number,
): DropTimes {
  const working = before.filter((device) =>
    ["ok", "warn", "unread"].includes(deviceStatus(device)),
  );
  const worked = new Set(working.map(({ id }) => id));
  const times: DropTimes = new Map();
  for (const device of after) {
    const time = known.get(device.id) ?? (worked.has(device.id) ? now : undefined);
    if (time && deviceStatus(device) === "down") times.set(device.id, time);
  }
  return times;
}

/** "Kamera 2", "Kamera 10"dan önce gelir. */
const { compare } = new Intl.Collator("tr", { numeric: true, sensitivity: "base" });

/** Aynı durumdakilerde önce son kopan, sonra son kontrolü başarısız olan, sonra ada göre */
export function byUrgency(devices: Device[], dropped: DropTimes = new Map()): Device[] {
  const rank = (device: Device) => ORDER.indexOf(deviceStatus(device));
  const time = ({ id }: Device) => dropped.get(id) ?? 0;
  return devices.toSorted(
    (a, b) =>
      rank(a) - rank(b) ||
      time(b) - time(a) ||
      Number(needsCare(b)) - Number(needsCare(a)) ||
      compare(a.name, b.name),
  );
}

/**
 * Aranan her sözcük adda, adreste, protokolde ya da durumda geçmeli. "siemens" yazan SIEMENS'i de
 * bulur. Yalnız başına yazılan sayı Slave ID de olabilir. "slave 4" yalnızca Slave ID'si 4 olandır, 14
 * ya da adresinde 4 geçen değil.
 */
export function matches(device: Device, query: string): boolean {
  const { name, target } = device;
  const lower = (value: string) => value.toLocaleLowerCase("tr").replaceAll("ı", "i");
  const slave = /(?:^|\s)(?:slave(?:\s+id)?|id)\s*(\d+)(?!\S)/;
  const wanted = slave.exec(lower(query))?.[1];
  if (wanted && target.unitId !== Number(wanted)) return false;
  const text = [
    name,
    endpoint(target),
    PROTOCOL_LABEL[target.protocol],
    target.unitId === null ? "" : "Slave ID",
    STATUS_LABEL[deviceStatus(device)],
  ].join(" ");
  return lower(query)
    .replace(slave, " ")
    .split(/\s+/)
    .every((word) => lower(text).includes(word) || word === String(target.unitId));
}

export function groups(
  devices: Device[],
  filter: Filter = "all",
  query = "",
  dropped?: DropTimes,
): { status: Status; devices: Device[] }[] {
  const shown = byUrgency(
    devices.filter(
      (device) =>
        (filter === "all" || needsCare(device) === (filter === "care")) && matches(device, query),
    ),
    dropped,
  );
  return ORDER.map((status) => ({
    status,
    devices: shown.filter((device) => deviceStatus(device) === status),
  })).filter((group) => group.devices.length);
}

/** Listede bir satır: tek cihaz ya da ortak sebebi olanlar */
export interface Block {
  devices: Device[];
  common?: Common;
}

const byAddress = (a: Device, b: Device) =>
  compare(endpoint(a.target), endpoint(b.target)) ||
  (a.target.unitId ?? 0) - (b.target.unitId ?? 0);

/**
 * Ortak sebebi olan en az üç cihaz tek satırda toplanır, ilk cihazın yerinde durur. Aramada görünen
 * daha azsa cihazların kendi satırları kalır.
 */
export function blocks(devices: Device[], commons: Common[]): Block[] {
  const groupOf = new Map(
    commons.flatMap((common) => common.devices.map(({ id }) => [id, common] as const)),
  );
  const visible = new Map<Common, Device[]>(commons.map((common) => [common, []]));
  for (const device of devices) visible.get(groupOf.get(device.id)!)?.push(device);
  return devices.flatMap((device): Block[] => {
    const common = groupOf.get(device.id);
    const members = common ? visible.get(common)! : [];
    if (members.length < ENOUGH) return [{ devices: [device], common }];
    return device === members[0] ? [{ devices: members.toSorted(byAddress), common }] : [];
  });
}
