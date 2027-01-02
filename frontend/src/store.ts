import { defineStore } from "pinia";
import { computed, ref } from "vue";
import * as api from "./api";
import {
  entryNeeded,
  type Device,
  type DeviceInput,
  type DeviceModel,
  type Entry,
  type ModelInput,
} from "./api";
import { commonCauses } from "./common";

const REFRESH_MS = 2000;
/** Açılışta sunucu yavaş olabilir. Sonrasında liste hemen gelir, gelmiyorsa uzun beklenmez. */
const FIRST_LIMIT_MS = 15_000;
const LIMIT_MS = 5_000;
/** Bu kadar bekleyip cevap alamayan tek soru yeter: zaman sınırına takılmıştır. */
const LONG_WAIT_MS = 4_000;

export const useDevices = defineStore("devices", () => {
  const devices = ref<Device[]>([]);
  /** Birlikte susanlar ve ortak sebepleri. Liste de cihazın sayfası da aynısını gösterir. */
  const commons = computed(() => commonCauses(devices.value));
  const loaded = ref(false);
  /** Sunucuya ulaşılamıyor mu? Öyleyse ekrandaki durumlar eskidir. Tek kaçan cevap sayılmaz. */
  const lost = ref(false);
  /** Son listenin geldiği an ve son cevapsız sorunun bittiği an. */
  const answeredAt = ref("");
  const missedAt = ref(0);
  let misses = 0;
  /** Giriş gerekiyorsa hangisi? Ekran bunu listeyi sorarken öğrenir, ayrıca sormaz. */
  const entry = ref<Entry>();

  /** Geç kalan eski cevap, ondan sonra sorulup gelmiş listeyi ezmesin diye sorular sıra alır. */
  let asked = 0;
  let shown = 0;
  async function refresh() {
    const turn = ++asked;
    const askedAt = Date.now();
    let needed = undefined as Entry | undefined;
    const answer = await api
      .listDevices(loaded.value ? LIMIT_MS : FIRST_LIMIT_MS)
      .catch((error: unknown) => void (needed = entryNeeded(error)));
    if (turn < shown) return;
    shown = turn;
    if (needed) {
      // Sunucu ayakta, yalnızca giriş bekliyor. Başka sekmede girilirse sonraki soru listeyi getirir.
      entry.value = needed;
      misses = 0;
      lost.value = false;
      return;
    }
    // Aradaki bir vekil sunucu liste yerine kendi sayfasını gönderebilir
    if (!Array.isArray(answer)) {
      missedAt.value = Date.now();
      lost.value = ++misses > 1 || missedAt.value - askedAt > LONG_WAIT_MS;
      return;
    }
    misses = 0;
    lost.value = false;
    entry.value = undefined;
    answeredAt.value = new Date().toISOString();
    devices.value = answer;
    loaded.value = true;
  }

  /**
   * Ekran açık olduğu sürece listeyi taze tutar. Bir cevap gelmeden yenisi sorulmaz. Yalnızca sekme
   * öne gelince ya da ağ dönünce sıra beklenmez.
   */
  function keepFresh(): () => void {
    let timer: number | undefined;
    let stopped = false;
    const loop = async () => {
      window.clearTimeout(timer);
      await refresh();
      window.clearTimeout(timer); // bu arada başka bir soru da sıraya girmiş olabilir
      if (!stopped) timer = window.setTimeout(loop, REFRESH_MS);
    };
    const askNow = () => void (document.hidden || loop());
    document.addEventListener("visibilitychange", askNow);
    window.addEventListener("online", askNow);
    void loop();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", askNow);
      window.removeEventListener("online", askNow);
    };
  }

  async function save(input: DeviceInput, id?: number) {
    const device = await (id === undefined ? api.createDevice(input) : api.updateDevice(id, input));
    // Liste o an alınamasa da kaydedilen cihaz görünür
    devices.value = [...devices.value.filter((other) => other.id !== device.id), device];
    await refresh();
    return device;
  }

  async function remove(id: number) {
    await api.deleteDevice(id);
    await refresh();
  }

  async function check(id: number) {
    await api.checkDevice(id);
    await refresh();
  }

  return {
    devices,
    commons,
    loaded,
    lost,
    entry,
    answeredAt,
    missedAt,
    refresh,
    keepFresh,
    save,
    remove,
    check,
  };
});

/** Cihaz modelleri. Az değişir, bu yüzden sürekli değil, gerektikçe alınır. */
export const useModels = defineStore("models", () => {
  const models = ref<DeviceModel[]>([]);
  const loaded = ref(false);

  /** Alınamazsa eskisi kalır, bir sonraki açılışta yine denenir. */
  async function load() {
    const answer = await api.listModels().catch(() => undefined);
    if (!answer) return;
    models.value = answer;
    loaded.value = true;
  }

  async function save(input: ModelInput, id?: number) {
    const model = await (id === undefined ? api.createModel(input) : api.updateModel(id, input));
    await load();
    return model;
  }

  async function remove(id: number) {
    await api.deleteModel(id);
    await load();
  }

  return { models, loaded, load, save, remove };
});
