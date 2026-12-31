/**
 * Ortak sebep: aynı sıralarda susan cihazları ağa, porta ve hataya göre toplar, tek muhtemel sebep
 * söyler. Ekrandan bağımsızdır, bu yüzden testi kolaydır.
 */

import type { Device, Target } from "./api";
import { CAN_WE_REACH, failedStep, IS_THERE_A_NEW_RULE, isSnmp } from "./diagnosis.ts";
import { deviceStatus, endpoint, hasAnswered } from "./status.ts";

export interface Common {
  /** Cihaz girip çıkınca değişmez, açık satır açık kalır. */
  key: string;
  /** Listedeki ortak satırın adı */
  title: string;
  devices: Device[];
  /** Boşsa ortak olan yalnızca adres ve hatadır, her cihazın kendi teşhisi geçerlidir. */
  cause?: Cause;
}
export interface Cause {
  /** Kontrollerin gösterdiği */
  fact: string;
  /** Tek muhtemel sebep. Listede de yazar. */
  guess: string;
  checks: string[];
}

/** İki cihaz rastlantı olabilir, listede de yer kazandırmaz. */
export const ENOUGH = 3;
/**
 * Son cevapla ilk hatanın arası daha uzunsa cihazın ne zaman sustuğu bilinmez: bilgisayar uyumuştur
 * ya da cihaza seyrek bakılıyordur.
 */
const SUDDEN_MS = 20 * 60_000;
/** Sırada bekleyen kontrol bu kadar gecikebilir. */
const LATE_MS = 2 * 60_000;

/** Hatanın türü. Kapalı cihaza kimi "cevap yok" kimi "yol yok" der, ikisi birdir. */
type Kind = "net" | "name" | "blocked" | "refused" | "closed" | "gateway" | "other";
function kindOf({ last }: Device): Kind {
  switch (last?.reason) {
    case "TIMEOUT":
    case "NO_ROUTE":
      return last.pingReplied ? "blocked" : "net";
    case "NAME_NOT_FOUND":
      return "name";
    case "REFUSED":
      return "refused";
    case "CONNECTION_CLOSED":
      return "closed";
    case "NO_RESPONSE":
    case "GATEWAY_TARGET":
      return "gateway";
    default:
      return "other";
  }
}

/** 10.20.3.7 → 10.20.3.x. Makine adının ve IPv6 adresinin ağı bilinmez. */
function network({ address }: Target): string {
  const net = /^(\d+\.\d+\.\d+)\.\d+$/.exec(address)?.[1];
  return net ? `${net}.x` : "";
}
const portName = ({ protocol, port }: Target) => `${isSnmp(protocol) ? "UDP" : "TCP"} ${port}`;

/** Bu hatanın ortak noktası nerede aranır? Boşsa ortak nokta yoktur. */
function placeOf(kind: Kind, target: Target): string {
  switch (kind) {
    case "net":
      return network(target);
    case "name":
      return "ad";
    case "gateway":
      return endpoint(target);
    case "other":
      return "";
    default:
      return portName(target);
  }
}

/** Takıldığı adım: 0 ağ, 1 port, 2 protokol. Cevap veren hepsini geçmiştir. */
const step = ({ last }: Device) => (last!.reason ? failedStep(last!) : 3);
/** Sonuç, değerler de okununca kaydedilir: cihaz o saatten bu kadar önce susmuş olabilir. */
const early = (at: string | null, { target }: Device) =>
  at ? Date.parse(at) - 2 * target.timeoutMs! - 1000 : -Infinity;
const failedAt = ({ firstFailedAt }: Device) =>
  firstFailedAt ? Date.parse(firstFailedAt) : -Infinity;

type Unit = (device: Device) => string | number;
const byAddress: Unit = ({ target }) => target.address;
const byUnitId: Unit = ({ target }) => target.unitId!;

/** Cihaz bu iki an arasında sustu. */
interface Silence {
  device: Device;
  unit: string | number;
  from: number;
  to: number;
  sudden: boolean;
}
const units = (some: Silence[]) => new Set(some.map(({ unit }) => unit)).size;

/**
 * Hepsi aynı anda susmuş olabilecek en kalabalık küme. Önce sustuğu an belli olan ayrı adresler,
 * sonra bütün adresler, eşitse cihazlar sayılır.
 */
function together(devices: Device[], unitOf: Unit): Silence[] {
  const all = devices.map((device): Silence => {
    const from = early(device.lastAnsweredAt, device);
    const to = failedAt(device);
    return { device, unit: unitOf(device), from, to, sudden: to - from <= SUDDEN_MS };
  });
  const weight = (some: Silence[]) =>
    [units(some.filter(({ sudden }) => sudden)), units(some), some.length].reduce(
      (sum, count) => sum * (all.length + 1) + count,
    );
  let best: Silence[] = [];
  for (const { from: at } of all) {
    const some = all.filter(({ from, to }) => from <= at && at <= to);
    if (weight(some) > weight(best)) best = some;
  }
  return best;
}

interface Outage {
  devices: Device[];
  /** Aynı yerde kopmadan sonra cevap veren var ya da yeterince cihaza henüz bakılmadı */
  partial: boolean;
  /** Birlikte susup yeniden ağda görünenler. Servisleri henüz açılmamış olabilir. */
  back: number;
}

/**
 * Takılanların içinden birlikte susanlar. near: aynı yerdeki bütün cihazlar. İçlerinde cevap veren
 * varsa rastlantıya karşı daha çok kanıt istenir.
 */
function outage(stuck: Device[], near: Device[], unitOf = byAddress): Outage | undefined {
  const cluster = together(stuck.filter(hasAnswered), unitOf);
  if (cluster.length < ENOUGH) return undefined;
  const from = Math.max(...cluster.map((one) => one.from));
  const since = Math.min(...cluster.map(({ to }) => to));

  const passes = (device: Device) => step(device) > step(stuck[0]);
  /** Birlikte susup şimdi görünen cihaz, yolun açık kaldığını göstermez: onarım yeni bitmiştir. */
  const isBack = (device: Device) =>
    hasAnswered(device) &&
    passes(device) &&
    failedAt(device) >= from &&
    failedAt(device) <= since + device.intervalSeconds! * 1000 + LATE_MS;
  const answered = (device: Device) =>
    early(device.lastAnsweredAt, device) > since ||
    (passes(device) && early(device.last!.checkedAt, device) > since);

  /** Geçidin arkasından cevap gelmiyorsa ağda görünen yalnızca geçittir. */
  const seen: Unit = (device) => (kindOf(device) === "gateway" ? byAddress(device) : device.id);
  const back = new Set(near.filter(isBack).map(seen)).size;
  const others = near.filter((device) => !isBack(device) && answered(device)).length;
  const waiting = near.filter((d) => passes(d) && !isBack(d) && !answered(d)).length;
  const partial = others > 0 || waiting * 4 >= cluster.length;
  const members = partial ? cluster.filter(({ sudden }) => sudden) : cluster;
  if (members.length < ENOUGH || units(members) < (partial ? ENOUGH : 2)) return undefined;
  return { devices: members.map(({ device }) => device), partial, back };
}

function groupBy(devices: Device[], keyOf: (device: Device) => string): [string, Device[]][] {
  const groups = new Map<string, Device[]>();
  for (const device of devices) {
    const key = keyOf(device);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(device);
  }
  return [...groups];
}

/**
 * Süzülmüş liste değil bütün cihazlar verilir, gizlenen cihaz cevap veriyor olabilir. Bir cihaz en
 * çok bir gruptadır. Başka zaman susanlar gruba girmez, onların sebebi ayrıdır.
 */
export function commonCauses(devices: Device[]): Common[] {
  // Community'si açılamayan cihaza hiç sorulmaz. Sebebi bellidir, ağla ilgisi yoktur.
  const watched = devices.filter(
    ({ enabled, last }) => enabled && last?.reason !== "COMMUNITY_UNREADABLE",
  );
  // NetWatch'ın yapamadığı kontrol cihaz hakkında bir şey göstermez
  const checked = watched.filter(({ last }) => last && last.reason !== "CHECK_FAILED");
  /** Adresin herhangi bir porttan en son cevap verdiği an */
  const replies = new Map<string, number>();
  for (const device of checked.filter((one) => step(one) > 0)) {
    const { address } = device.target;
    const at = early(device.last!.checkedAt, device);
    replies.set(address, Math.max(at, replies.get(address) ?? at));
  }
  /** Cihaz sustuktan sonra adresi cevap verdiyse ağ da adres de çalışıyordur. */
  const reached = (device: Device) =>
    (replies.get(device.target.address) ?? -Infinity) > failedAt(device);

  let rest = watched.filter((device) => device.last && deviceStatus(device) === "down");
  const found: Common[] = [];
  const add = (common: Common) => {
    const taken = new Set(common.devices.map(({ id }) => id));
    rest = rest.filter(({ id }) => !taken.has(id));
    found.push(common);
  };

  // Hepsi sustuysa sebep en son susanlardan bellidir. Önceden kapalı duranlar bunu gizlemesin.
  const silent = rest.filter((device) => step(device) === 0);
  const lastAnswer = Math.max(
    ...silent.filter(hasAnswered).map((device) => early(device.lastAnsweredAt, device)),
  );
  const all = outage(
    silent.filter((device) => failedAt(device) >= lastAnswer),
    checked,
  );
  // Yalnızca adlar bulunamıyorsa bağlantı değil ad sunucusu düşünülür
  if (all && !all.partial && all.devices.some((device) => kindOf(device) !== "name"))
    add({ key: "hepsi", ...explainAll(all, watched.length) });

  /** Hiç cevap gelmeyen ağların anahtarları */
  const lost = new Set<string>();
  for (const [key, stuck] of groupBy(rest, (device) => {
    const kind = kindOf(device);
    return `${kind} ${placeOf(kind, device.target)}`;
  })) {
    const kind = kindOf(stuck[0]);
    const place = placeOf(kind, stuck[0].target);
    if (!place) continue;
    const near = checked.filter(({ target }) => placeOf(kind, target) === place);
    const one = outage(
      kind === "net" ? stuck.filter((device) => !reached(device)) : stuck,
      near,
      kind === "gateway" ? byUnitId : byAddress,
    );
    if (!one) continue;
    if (kind === "net" && !one.partial) lost.add(key);
    add({ key, ...explainOutage(kind, place, one, watched) });
  }

  for (const [net, stuck] of groupBy(rest, ({ target }) => network(target))) {
    const isNew = (device: Device) => !hasAnswered(device) && (!device.last || step(device) === 0);
    const near = devices.filter(({ target }) => network(target) === net);
    if (!net || !near.every(isNew) || new Set(stuck.map(byAddress)).size < ENOUGH) continue;
    add({ key: `yeni ${net}`, ...explainNever(net, stuck) });
  }

  for (const [key, stuck] of groupBy(rest, (device) => {
    const kind = kindOf(device);
    const error = kind === "net" ? kind : `${device.last!.reason} ${device.last!.pingReplied}`;
    return `${endpoint(device.target)} ${error}`;
  })) {
    if (stuck.length < ENOUGH) continue;
    // Daha geniş bir arıza zaten söylendiyse adres ayrıca suçlanmaz
    const net = `net ${network(stuck[0].target)}`;
    const isHere = (device: Device) => byAddress(device) === byAddress(stuck[0]);
    const wider = found.some(
      (common) =>
        common.key === "hepsi" ||
        (common.key === net && (lost.has(net) || common.devices.some(isHere))),
    );
    const dead = kindOf(stuck[0]) === "net" && !stuck.every(reached) && !wider;
    add({ key, ...explainAddress(stuck, watched, dead) });
  }
  return found;
}

export const commonOf = (commons: Common[], id: number) =>
  commons.find(({ devices }) => devices.some((device) => device.id === id));

/**
 * Yeni kopanların hepsi, sebebi zaten görünen bir gruba mı katıldı? Aynı arızada onlarca cihaz tek
 * tek düşer, her biri için yeniden haber verilmez.
 */
export function alreadyKnown(commons: Common[], before: Device[], after: Device[]): boolean {
  const down = (devices: Device[]) =>
    new Set(devices.filter((device) => deviceStatus(device) === "down").map(({ id }) => id));
  const old = down(before);
  return [...down(after)]
    .filter((id) => !old.has(id))
    .every((id) => {
      const common = commonOf(commons, id);
      return common?.cause && common.devices.some((device) => old.has(device.id));
    });
}

/** "Kazan, Pompa ve 3 cihaz daha" */
export function someNames(devices: Device[], limit: number): string {
  const names = devices.map(({ name }) => name);
  if (names.length < 2) return names.join("");
  const more = names.length - limit;
  const shown = names.slice(0, more > 1 ? limit : -1).join(", ");
  return `${shown} ve ${more > 1 ? `${more} cihaz daha` : names.at(-1)}`;
}

/* --- Sözler: önce kanıtlanan, sonra tek muhtemel sebep. Öbür ihtimaller bakılacak yerlerdir. --- */

const ARE_THEY_ON =
  "Cihazların ışıkları yanıyor mu? Yanmıyorsa ortak elektriğe bak, makineler bilerek kapatılmış da olabilir.";
const DID_OUR_IP_CHANGE =
  "NetWatch'ın çalıştığı bilgisayarın IP adresi değişti mi? İzin eski adrese verilmiş olabilir.";
const DID_THEY_RESTART = "Cihazlar yeni mi açıldı? Birkaç dakika sonra yeniden bak.";
const IS_THE_SWITCH_ON = "Işıklar yanıyorsa bağlı oldukları switch açık mı, kablosu takılı mı?";

type Words = Omit<Common, "key">;

const comingBack = (fact: string, back: number): Cause => ({
  fact,
  guess: `${back} cihaz ağda görünüyor, öbürleri son kontrolde cevap vermedi`,
  checks: ["Bağlantı yeni mi geldi? Şimdi dene'ye bas.", ARE_THEY_ON, IS_THE_SWITCH_ON],
});

function explainAll({ devices, back }: Outage, watched: number): Words {
  const count = devices.length;
  return {
    devices,
    title:
      count === watched
        ? `İzlenen ${count} cihazın hepsi`
        : `İzlenen ${watched} cihazdan ${count} tanesi`,
    cause: back
      ? comingBack("İzlenen cihazlar susmuştu.", back)
      : {
          fact: `${count} cihaz sustu, ondan sonra izlenen hiçbir cihazdan cevap gelmedi.`,
          guess: "Büyük ihtimalle NetWatch ile cihazların ağı arasındaki bağlantı koptu",
          checks: [
            "NetWatch'ın çalıştığı bilgisayarın ağ kablosu takılı mı, VPN kullanılıyorsa bağlı mı?",
            "O bilgisayardan bir cihaza ping at, cevap geliyor mu? Geliyorsa NetWatch'ı yeniden başlat.",
            "Tesisin elektriği ya da ana switch'i kapalı mı? Makineler bilerek kapatılmış da olabilir.",
          ],
        },
  };
}

function explainOutage(kind: Kind, place: string, one: Outage, watched: Device[]): Words {
  const { devices } = one;
  const count = devices.length;
  const say = (title: string, cause: Cause): Words => ({ devices, title, cause });
  switch (kind) {
    case "net":
      return say(`${place} ağında ${count} cihaz`, explainNetwork(place, one));
    case "name":
      return say(`Adı bulunamayan ${count} cihaz`, {
        fact: `${count} cihazın adı artık bir adrese karşılık gelmiyor.`,
        guess: "Büyük ihtimalle ad sunucusu (DNS) bu adları artık bulamıyor",
        checks: [
          "VPN bağlı mı? Şirket içi adlar çoğu zaman yalnızca VPN'de bulunur.",
          "Bu bilgisayarın DNS ayarı değişti mi?",
          "Cihazlar açık mı? Bazı ağlarda kapalı cihazın adı da silinir.",
          "Ad yerine cihazın IP adresini yazmayı dene.",
        ],
      });
    case "refused":
      // Elektrik gelince cihaz ağa servisinden önce döner
      return say(`${place} portu kapanan ${count} cihaz`, {
        fact: `${count} cihazda ${place} portu açıktı, artık bağlantıyı reddediyor.`,
        guess: "Büyük ihtimalle bu cihazlarda portu dinleyen servis çalışmıyor",
        checks: [
          DID_THEY_RESTART,
          IS_THERE_A_NEW_RULE,
          "Cihazlara toplu güncelleme ya da ayar değişikliği yapıldı mı?",
        ],
      });
    case "closed":
      return say(`Bağlantıyı kapatan ${count} cihaz`, {
        fact: `${count} cihaz bağlantıyı kabul edip cevap vermeden kapatıyor.`,
        guess: "Büyük ihtimalle bu cihazlar NetWatch'ın adresini artık kabul etmiyor",
        checks: [
          DID_OUR_IP_CHANGE,
          "Cihazların izinli adres listesi değişti mi?",
          "Cihazlara yeni bir program bağlandı mı? Bağlantı sınırı dolmuş olabilir.",
        ],
      });
    case "gateway":
      return say(addressTitle(devices, watched), {
        fact: `Ağ geçidinin portu açık ama arkasındaki ${count} cihaz artık cevap vermiyor.`,
        guess: "Büyük ihtimalle geçidin arkasındaki hatta (RS-485) kopukluk var",
        checks: [
          "Arkadaki cihazların elektriği var mı?",
          "Geçitten çıkan kablo takılı mı? Cevap veren cihaz varsa son cevap verenle susan ilk cihazın arasına bak.",
          "Arızalı bir cihaz hattı kilitlemiş olabilir mi? Cihazları ayırmadan önce sahadakilere sor.",
        ],
      });
    default:
      return isSnmp(devices[0].target.protocol)
        ? say(`SNMP'ye cevap vermeyen ${count} cihaz`, {
            fact: `${count} cihaz ping'e cevap veriyor ama SNMP'ye artık cevap vermiyor.`,
            guess: "Büyük ihtimalle bu cihazların SNMP izni birlikte değişti",
            checks: [
              DID_THEY_RESTART,
              "Cihazlarda community ya da izinli adres listesi değiştirildi mi?",
              DID_OUR_IP_CHANGE,
              `Güvenlik duvarı ${place} portuna izin veriyor mu?`,
            ],
          })
        : say(`${place} portu cevap vermeyen ${count} cihaz`, {
            fact: `${count} cihaz ping'e cevap veriyor ama ${place} portu artık cevap vermiyor.`,
            guess: "Büyük ihtimalle bir güvenlik duvarı bu portu kesiyor",
            checks: [IS_THERE_A_NEW_RULE, DID_OUR_IP_CHANGE, DID_THEY_RESTART],
          });
  }
}

function explainNetwork(net: string, { devices, partial, back }: Outage): Cause {
  const count = devices.length;
  if (partial)
    return {
      fact: `${net} ağında ${count} cihaz aynı sıralarda sustu.`,
      guess: "Büyük ihtimalle bağlı oldukları ortak switch durdu",
      checks: [
        ARE_THEY_ON,
        IS_THE_SWITCH_ON,
        "IP adresleri değişmiş olabilir mi? Elektrik gidip gelince değişebilir.",
      ],
    };
  if (back) return comingBack(`${net} ağındaki cihazlar susmuştu.`, back);
  return {
    fact: `${net} ağında ${count} cihaz sustu, ondan sonra bu ağdan cevap gelmedi.`,
    guess: "Büyük ihtimalle bu ağa giden bağlantı koptu",
    checks: [
      ARE_THEY_ON,
      "Işıklar yanıyorsa bu ağın switch'i açık mı, kablosu takılı mı?",
      "Bu ağ uzaktaysa aradaki VPN ya da internet hattı çalışıyor mu?",
    ],
  };
}

const explainNever = (net: string, devices: Device[]): Words => ({
  devices,
  title: `${net} ağında ${devices.length} cihaz`,
  cause: {
    fact: `${net} ağındaki ${devices.length} cihaz bu ayarlarla hiç cevap vermedi. Bu ağdan cevap veren başka cihaz da yok.`,
    guess: "Büyük ihtimalle NetWatch'ın çalıştığı bilgisayar bu ağa ulaşamıyor",
    checks: [
      "O bilgisayardan cihazlardan birine ping at, cevap geliyor mu? Geliyorsa sorun NetWatch'ın (Docker) ağ ayarında.",
      "Adreslerin ağ kısmı doğru mu?",
      "Bu ağa ulaşmak için VPN, router ayarı ya da güvenlik duvarı izni gerekiyor mu?",
    ],
  },
});

/** İzlenmeyen cihazlar sayılmaz. */
function addressTitle(devices: Device[], watched: Device[]): string {
  const address = endpoint(devices[0].target);
  const here = watched.filter(({ target }) => endpoint(target) === address).length;
  return devices.length === here
    ? `Bu adresteki ${here} cihazın hepsi`
    : `Bu adresteki ${here} cihazdan ${devices.length} tanesi`;
}

/** dead: adresten hiç cevap gelmiyor. Sorun arkadakilerde değil, adresin kendisindedir. */
function explainAddress(devices: Device[], watched: Device[], dead: boolean): Words {
  const title = addressTitle(devices, watched);
  if (!dead) return { devices, title };
  const gateway = devices[0].target.protocol === "MODBUS_TCP";
  return {
    devices,
    title,
    cause: {
      fact: `${devices.length} cihaz aynı adresi kullanıyor, bu adresten cevap gelmiyor.`,
      guess: `Büyük ihtimalle tek sorun bu adresteki ${gateway ? "ağ geçidinde" : "cihazda"}`,
      checks: [
        `${gateway ? "Ağ geçidi" : "Cihaz"} açık mı, ağ kablosu takılı mı?`,
        "IP adresi doğru mu, sonradan değişmiş olabilir mi?",
        CAN_WE_REACH,
      ],
    },
  };
}
