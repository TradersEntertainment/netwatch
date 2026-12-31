import assert from "node:assert/strict";
import { test } from "node:test";
import type { Device, Reason, Target } from "./api.ts";
import { alreadyKnown, commonCauses, someNames, type Common } from "./common.ts";

/** 10:00'dan bu kadar saniye sonra */
const at = (second: number) => new Date(Date.UTC(2026, 11, 25, 10, 0, second)).toISOString();
const DAY = 86_400;
const HOUR = 3600;

type More = Partial<Omit<Device, "target">> & { target?: Partial<Target> };
let id = 0;
/** Adres "10.20.3.7" ya da "10.20.3.7:5020" yazılır. Beş dakika sonra da cevap vermiştir. */
function working(place: string, more: More = {}): Device {
  const [address, port = "502"] = place.split(":");
  const last = { checkedAt: at(300), reason: null, latencyMs: 9, pingReplied: null, detail: null };
  return {
    id: ++id,
    name: `Cihaz ${id}`,
    modelId: null,
    intervalSeconds: 30,
    latencyWarnMs: null,
    enabled: true,
    state: "OK",
    consecutiveFailures: 0,
    last,
    lastAnsweredAt: at(300),
    firstFailedAt: null,
    values: null,
    valuesReadAt: null,
    ...more,
    target: {
      address,
      protocol: "MODBUS_TCP",
      port: Number(port),
      unitId: 1,
      community: null,
      timeoutMs: 3000,
      ...more.target,
    },
  };
}
type Fall = { answered?: number; failed?: number; checked?: number; ping?: boolean };
/** Cevap verirken susan cihaz */
function fell(place: string, reason: Reason = "TIMEOUT", fall: Fall = {}, more: More = {}): Device {
  const { answered = 0, failed = answered + 30, checked = failed + 60, ping = false } = fall;
  return working(place, {
    state: "ERISILEMEZ",
    consecutiveFailures: 3,
    last: { checkedAt: at(checked), reason, latencyMs: null, pingReplied: ping, detail: null },
    lastAnsweredAt: at(answered),
    firstFailedAt: at(failed),
    ...more,
  });
}
/** Hiç cevap vermemiş cihaz */
const never = (place: string, reason: Reason = "TIMEOUT") =>
  fell(place, reason, {}, { lastAnsweredAt: null });
const snmp = { target: { protocol: "SNMP_V2C", port: 161, unitId: null } } as const;
const elsewhere = working("192.168.1.5");

/** Her sonuçta geçerli olanlara da bakar. */
function causes(devices: Device[]): Common[] {
  const found = commonCauses(devices);
  const members = found.flatMap((common) => common.devices);
  assert.equal(new Set(members).size, members.length, "bir cihaz iki grupta");
  assert.equal(new Set(found.map(({ key }) => key)).size, found.length, "aynı anahtar iki kez");
  for (const { devices: some, cause } of found) {
    assert.ok(some.length >= 3);
    if (!cause) continue;
    assert.match(cause.fact, /\.$/);
    assert.match(cause.guess, /^Büyük ihtimalle .*[^.]$|ağda görünüyor/);
    assert.ok(cause.checks.length > 1);
  }
  return found;
}
/** Tek grup beklenir. */
function only(devices: Device[]): Common {
  const found = causes(devices);
  assert.equal(found.length, 1);
  return found[0];
}

test("aynı ağda birlikte susanlar ortak switch'e bağlanır, çalışan komşu gruba girmez", () => {
  const some = [
    fell("10.20.3.11", "TIMEOUT", { answered: 0 }),
    fell("10.20.3.12", "NO_ROUTE", { answered: 10 }),
    fell("10.20.3.13", "TIMEOUT", { answered: 20 }, { target: { protocol: "PING", port: null } }),
  ];
  const { key, title, devices, cause } = only([working("10.20.3.1"), ...some]);
  assert.equal(title, "10.20.3.x ağında 3 cihaz");
  assert.deepEqual(devices, some);
  assert.match(cause!.fact, /aynı sıralarda sustu/);
  assert.match(cause!.guess, /ortak switch/);

  // Dördüncü cihaz katılınca açık satır kapanmasın diye anahtar aynı kalır
  const grown = only([working("10.20.3.1"), ...some, fell("10.20.3.14")]);
  assert.equal(grown.key, key);
  assert.equal(grown.devices.length, 4);
});

test("ayrı zamanlarda susanlar, iki cihaz ve üç ayrı ağ gruplanmaz", () => {
  const apart = [0, 2 * HOUR, DAY].map((answered, i) =>
    fell(`10.20.3.${11 + i}`, "TIMEOUT", { answered }),
  );
  assert.deepEqual(causes([working("10.20.3.1", { lastAnsweredAt: at(2 * DAY) }), ...apart]), []);
  assert.deepEqual(causes([elsewhere, fell("10.20.3.11"), fell("10.20.3.12")]), []);
  assert.deepEqual(
    causes([elsewhere, fell("10.20.3.11"), fell("10.20.4.11"), fell("10.20.5.11")]),
    [],
  );
  // Art arda elle kapatılan makineler: komşu ikisi aynı ana denk gelebilir, üçü gelmez
  const offOneByOne = [0, 40, 80, 120, 160].map((answered, i) =>
    fell(`10.20.3.${21 + i}`, "TIMEOUT", { answered }),
  );
  assert.deepEqual(causes([working("10.20.3.1"), ...offOneByOne]), []);
});

test("ağdan cevap gelmiyorsa bağlantı kopmuştur, başka zaman susan ve hiç cevap vermeyen ayrı kalır", () => {
  const some = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) => fell(place));
  const old = fell("10.20.3.40", "TIMEOUT", { answered: -DAY });
  const { devices, cause } = only([elsewhere, old, never("10.20.3.41"), ...some]);
  assert.deepEqual(devices, some);
  assert.match(cause!.guess, /bu ağa giden bağlantı koptu/);
});

test("hiçbir cihazdan cevap gelmiyorsa sorun NetWatch ile cihazların arasındadır", () => {
  const all = [fell("10.20.3.11"), fell("10.20.4.12"), fell("plc.tesis", "NAME_NOT_FOUND")];
  const { key, title, cause } = only(all);
  assert.equal(key, "hepsi");
  assert.equal(title, "İzlenen 3 cihazın hepsi");
  assert.match(cause!.guess, /NetWatch ile cihazların ağı arasındaki/);

  const oneNetwork = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) => fell(place));
  assert.equal(only(oneNetwork).key, "hepsi");
  assert.equal(only([...oneNetwork, never("10.9.9.9")]).title, "İzlenen 4 cihazdan 3 tanesi");
  // Portu kapalı da olsa ağdan cevap veren cihaz varsa bağlantı kopmamıştır
  assert.notEqual(only([...oneNetwork, never("10.9.9.9", "REFUSED")]).key, "hepsi");
});

test("önceden kapalı duran kalabalık, bağlantının sonradan koptuğunu gizlemez", () => {
  const off = Array.from({ length: 12 }, (_, i) =>
    fell(`10.20.3.${11 + i}`, "TIMEOUT", { answered: -3 * HOUR }),
  );
  const now = [4, 5, 6, 7].flatMap((net) => [fell(`10.20.${net}.11`), fell(`10.20.${net}.12`)]);
  const [all, older] = causes([...off, ...now]);
  assert.equal(all.key, "hepsi");
  assert.deepEqual(all.devices, now);
  assert.deepEqual(older.devices, off);
});

test("elektrik gelince servisi henüz açılmayan cihaz yüzünden switch suçlanmaz", () => {
  const some = [11, 12, 13, 14, 15].map((i) => fell(`10.20.3.${i}`));
  const booting = fell("10.20.3.16", "REFUSED", { checked: HOUR });
  const { key, cause } = only([...some, booting]);
  assert.equal(key, "hepsi");
  assert.match(cause!.guess, /^1 cihaz ağda görünüyor/);

  // Ping'e cevap verenler ayrı satırdadır, onların portu kapalıdır
  const pingOnly = [16, 17, 18].map((i) => fell(`10.20.3.${i}`, "TIMEOUT", { ping: true }));
  const [silent, blocked] = causes([...some, ...pingOnly]);
  assert.match(silent.cause!.guess, /^3 cihaz ağda görünüyor/);
  assert.doesNotMatch(silent.cause!.fact, /\d/); // susanların sayısı cihazlar döndükçe değişir
  assert.deepEqual(blocked.devices, pingOnly);

  // Ağ geçidi açıldı ama arkasındakiler susuyor: görünen yalnızca geçittir
  const meters = [1, 2, 3].map((unitId) =>
    fell("10.20.3.5", "GATEWAY_TARGET", {}, { target: { unitId } }),
  );
  const [plcs, line] = causes([...some, ...meters]);
  assert.match(plcs.cause!.guess, /^1 cihaz ağda görünüyor/);
  assert.match(line.cause!.guess, /RS-485/);
});

test("adresleri başka porttan cevap veren cihazlarda ağ suçlanmaz", () => {
  const places = [11, 12, 13].map((i) => `10.20.3.${i}`);
  const database = places.map((place) => fell(`${place}:1433`));
  assert.deepEqual(causes([...database, ...places.map((p) => working(`${p}:3389`))]), []);
  // Öbür porta kopmadan sonra bakılmadıysa eski cevabı kanıt değildir
  const last = { ...elsewhere.last!, checkedAt: at(5) };
  const before = places.map((p) => working(`${p}:3389`, { last, lastAnsweredAt: at(5) }));
  assert.equal(only([...database, ...before]).title, "10.20.3.x ağında 3 cihaz");
});

test("yeterince cihaza henüz bakılmadıysa hepsinin koptuğu söylenmez", () => {
  const some = [11, 12, 13, 14, 15].map((i) => fell(`10.20.3.${i}`));
  const last = { ...elsewhere.last!, checkedAt: at(5) };
  const notYet = [1, 2].map((i) => working(`10.20.3.${i}`, { last, lastAnsweredAt: at(5) }));
  const { key, cause } = only([...some, ...notYet]);
  assert.equal(key, "net 10.20.3.x");
  assert.match(cause!.guess, /ortak switch/);
  assert.equal(only([...some, notYet[0]]).key, "hepsi");
});

test("bilgisayar uyurken susanların aynı anda sustuğu söylenmez", () => {
  const asleep = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) =>
    fell(place, "TIMEOUT", { answered: 0, failed: 14 * HOUR }),
  );
  const awake = { lastAnsweredAt: at(15 * HOUR) };
  assert.deepEqual(causes([working("10.20.3.1", awake), ...asleep]), []);
  // Ağda cevap veren yoksa zaman söylenmeden toplanır
  const { cause } = only([working("192.168.1.5", awake), ...asleep]);
  assert.doesNotMatch(cause!.fact, /aynı/);
});

test("onarımdan sonra ilk dönen cihaz yüzünden sebep değişmez, ağda göründüğü yazar", () => {
  const some = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) => fell(place));
  const last = { ...elsewhere.last!, checkedAt: at(HOUR) };
  const back = working("10.20.3.14", { last, lastAnsweredAt: at(HOUR), firstFailedAt: at(33) });
  const far = working("192.168.1.5", { last, lastAnsweredAt: at(HOUR) });
  assert.match(only([far, back, ...some]).cause!.guess, /^1 cihaz ağda görünüyor/);
  assert.match(only([back, ...some]).cause!.guess, /^1 cihaz ağda görünüyor/);
  // Hiç susmamış komşu ise ağın çalıştığını gösterir
  assert.match(only([back, working("10.20.3.1"), ...some]).cause!.guess, /ortak switch/);
});

test("aynı portta takılanlar farklı ağlarda da toplanır", () => {
  const blocked = (more: More = {}) =>
    ["10.20.3.11", "10.20.4.12", "10.20.5.13"].map((place) =>
      fell(place, "TIMEOUT", { ping: true }, more),
    );
  const port = only([elsewhere, ...blocked()]);
  assert.equal(port.title, "TCP 502 portu cevap vermeyen 3 cihaz");
  assert.match(port.cause!.guess, /güvenlik duvarı bu portu kesiyor/);
  assert.match(only(blocked(snmp)).cause!.guess, /SNMP izni/);
  assert.equal(causes([...blocked(), ...blocked(snmp)]).length, 2);
});

test("portu birlikte kapanan cihazlarda servis çalışmıyordur, önce yeni açılıp açılmadığı sorulur", () => {
  const refused = ["10.20.3.11", "10.20.3.12", "10.20.4.13"].map((p) => fell(p, "REFUSED"));
  const { title, cause } = only(refused);
  assert.equal(title, "TCP 502 portu kapanan 3 cihaz");
  assert.match(cause!.guess, /servis çalışmıyor/);
  assert.match(cause!.checks[0], /yeni mi açıldı/);
});

test("bağlantıyı birlikte kapatanlar ve adı birlikte kaybolanlar hataya göre toplanır", () => {
  const closed = ["10.20.3.11", "10.20.3.12", "10.20.4.13"].map((place) =>
    fell(place, "CONNECTION_CLOSED"),
  );
  assert.match(only([elsewhere, ...closed]).cause!.guess, /adresini artık kabul etmiyor/);
  const names = ["plc1.tesis", "plc2.tesis", "plc3.tesis"].map((name) =>
    fell(name, "NAME_NOT_FOUND"),
  );
  assert.match(only([elsewhere, ...names]).cause!.guess, /ad sunucusu/);
  // Bütün cihazlar adla yazılmışsa da bağlantı suçlanmaz
  assert.match(only(names).cause!.guess, /ad sunucusu/);
});

test("ağ geçidinin arkasında birlikte susanlarda hat, ayrı ayrı susanlarda yalnızca adres ortaktır", () => {
  const meter = (unitId: number, fall: Fall = {}, more: More = {}) =>
    fell("10.20.2.5", "GATEWAY_TARGET", fall, { target: { unitId }, ...more });
  const some = [1, 2, 3].map((unitId) => meter(unitId));
  const { title, devices, cause } = only([
    ...some,
    meter(4, { answered: -90 * DAY }),
    working("10.20.2.5", { target: { unitId: 5 } }),
  ]);
  assert.equal(title, "Bu adresteki 5 cihazdan 3 tanesi");
  assert.deepEqual(devices, some);
  assert.match(cause!.guess, /RS-485/);

  const months = [1, 2, 3].map((unitId) => meter(unitId, { answered: -30 * unitId * DAY }));
  assert.equal(only([elsewhere, ...months, working("10.20.2.5")]).cause, undefined);
  const added = [1, 2, 3].map((unitId) => meter(unitId, {}, { lastAnsweredAt: null }));
  assert.equal(only([elsewhere, ...added]).cause, undefined);
  // Aynı cihaz iki kez eklenmişse, cevapların sırası ne olursa olsun üçü bir arada kalır
  for (const order of [
    [5, 0, 10],
    [0, 5, 10],
    [10, 5, 0],
  ]) {
    const twice = order.map((answered, i) => meter(i ? 2 : 1, { answered }));
    const { devices: three, cause: line } = only([elsewhere, ...twice]);
    assert.equal(three.length, 3);
    assert.match(line!.guess, /RS-485/);
  }
  // Üç kez eklenmiş tek cihazın arkasında hat yoktur
  const same = [1, 1, 1].map((unitId) => meter(unitId));
  assert.equal(only([elsewhere, ...same]).cause, undefined);
});

test("aynı adresten hiç cevap gelmiyorsa sorun o adrestedir, zamana bakılmaz", () => {
  const some = [0, -DAY].map((answered) => fell("10.20.2.5", "TIMEOUT", { answered }));
  const group = [...some, never("10.20.2.5", "NO_ROUTE")];
  const { title, cause } = only([elsewhere, ...group]);
  assert.equal(title, "Bu adresteki 3 cihazın hepsi");
  assert.match(cause!.guess, /tek sorun bu adresteki ağ geçidinde/);
  assert.equal(only([elsewhere, ...group, working("10.20.2.5")]).cause, undefined);
  // Aynı adresin başka portu cevap veriyorsa adres suçlanmaz
  assert.equal(only([elsewhere, ...group, working("10.20.2.5:80")]).cause, undefined);

  // Bağlantı da koptuysa eskiden susanlar için ayrıca ağ geçidi suçlanmaz
  const rest = [fell("10.20.2.5"), fell("10.20.4.11"), fell("10.20.5.11")];
  const old = [2, 3, 4].map((day) => fell("10.20.2.5", "TIMEOUT", { answered: -day * DAY }));
  const [all, address] = causes([...rest, ...old]);
  assert.equal(all.key, "hepsi");
  assert.deepEqual(address.devices, old);
  assert.equal(address.cause, undefined);

  // Yalnızca bu ağ koptuysa da öyle
  const net = [11, 12, 13].map((i) => fell(`10.20.2.${i}`));
  const added = [1, 2, 3].map(() => never("10.20.2.5"));
  const [lost, meters] = causes([elsewhere, ...net, ...added]);
  assert.match(lost.cause!.guess, /bu ağa giden bağlantı koptu/);
  assert.deepEqual(meters.devices, added);
  assert.equal(meters.cause, undefined);
  // Ağın yalnızca bir kısmı sustuysa eskiden bozulan ağ geçidinin sebebi kalır
  const part = causes([elsewhere, working("10.20.2.1"), ...net, ...added]);
  assert.match(part[0].cause!.guess, /ortak switch/);
  assert.match(part[1].cause!.guess, /ağ geçidinde/);
});

test("ağ geçidinin iki portu birden susunca iki satır da ağ geçidini gösterir", () => {
  const ports = [502, 503].flatMap((port) => [1, 2, 3].map(() => fell(`10.20.2.5:${port}`)));
  const found = causes([elsewhere, ...ports]);
  assert.equal(found.length, 2);
  for (const { cause } of found) assert.match(cause!.guess, /ağ geçidinde/);
});

test("hiç cevap vermemiş bir ağa NetWatch ulaşamıyordur", () => {
  const fresh = ["10.20.5.11", "10.20.5.12", "10.20.5.13"].map((place) => never(place));
  const { title, cause } = only([elsewhere, ...fresh]);
  assert.equal(title, "10.20.5.x ağında 3 cihaz");
  assert.match(cause!.guess, /bu ağa ulaşamıyor/);

  // Bu ağdan bir kez bile cevap geldiyse ağ suçlanmaz, izlenmeyen cihazınki de sayılır
  const paused = working("10.20.5.1", { enabled: false, state: null, last: null });
  assert.deepEqual(causes([elsewhere, ...fresh, paused]), []);
  const refused = ["10.20.5.11", "10.20.5.12", "10.20.5.13"].map((p) => never(p, "REFUSED"));
  assert.deepEqual(causes([elsewhere, ...refused]), []); // her birinin kendi teşhisi portu söyler
});

test("izlenmeyen ve NetWatch'ın bakamadığı cihaz kanıt sayılmaz", () => {
  const some = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) => fell(place));
  const failed = { ...elsewhere.last!, reason: "CHECK_FAILED" as const };
  const others = [
    working("10.20.3.1", { enabled: false, state: null }),
    working("10.20.3.2", { last: failed, lastAnsweredAt: at(0) }),
    working("10.20.3.3", { last: null, state: null, lastAnsweredAt: null }),
  ];
  assert.equal(only([...some, ...others]).key, "hepsi");
});

test("community'si açılamayan cihazlar için ağ suçlanmaz", () => {
  const unread = ["10.20.3.11", "10.20.3.12", "10.20.3.13"].map((place) =>
    fell(place, "COMMUNITY_UNREADABLE", {}, snmp),
  );
  assert.deepEqual(causes([elsewhere, ...unread]), []);
  assert.deepEqual(causes(unread), []);
});

test("IPv6 adresinin ve makine adının ağı uydurulmaz", () => {
  const places = ["fe80--11", "plc1.tesis", "plc2.tesis"].map((place) => fell(place));
  places[0].target.address = "fe80::11";
  assert.deepEqual(causes([elsewhere, ...places]), []);
});

test("bilinen bir arızaya katılan cihaz için yeniden haber verilmez", () => {
  const some = ["10.20.3.11", "10.20.3.12", "10.20.3.13", "10.20.3.14"].map((p) => fell(p));
  const other = fell("192.168.1.7", "REFUSED");
  const upTo = (count: number) =>
    [...some, other].map((one, i) => (i < count ? one : { ...one, state: "OK" as const }));
  const known = (before: Device[], after: Device[]) =>
    alreadyKnown(commonCauses(after), before, after);
  assert.equal(known(upTo(0), upTo(3)), false); // üçü aynı anda düştü, bu yeni bir arızadır
  assert.equal(known(upTo(1), upTo(2)), false); // ortak sebep henüz belli değil
  assert.equal(known(upTo(3), upTo(4)), true);
  assert.equal(known(upTo(3), upTo(5)), false); // biri başka bir arıza

  // Yalnızca adresi ortak olan arızalar birbirini susturmaz
  const meters = [1, 2, 3].map((n) =>
    fell("10.20.2.5", "NO_RESPONSE", { answered: -n * DAY }, { target: { unitId: n } }),
  );
  const before = meters.map((one, i) => (i ? one : { ...one, state: "OK" as const }));
  assert.equal(known(before, meters), false);
});

test("uzun liste ilk adlarla kısaltılır", () => {
  const some = ["Kazan", "Pompa", "Vana", "Fan"].map((name) => working("10.0.0.1", { name }));
  assert.equal(someNames(some, 2), "Kazan, Pompa ve 2 cihaz daha");
  assert.equal(someNames(some.slice(1), 2), "Pompa, Vana ve Fan");
  assert.equal(someNames(some.slice(2), 3), "Vana ve Fan");
  assert.equal(someNames(some.slice(3), 3), "Fan");
});
