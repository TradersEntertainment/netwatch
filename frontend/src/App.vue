<script setup lang="ts">
import Button from "primevue/button";
import ConfirmDialog from "primevue/confirmdialog";
import Toast from "primevue/toast";
import { useToast } from "primevue/usetoast";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import { readError, signOut, type Device } from "./api";
import pcPicture from "./assets/pc.webp";
import { alreadyKnown } from "./common";
import DeviceDetail from "./components/DeviceDetail.vue";
import DeviceForm from "./components/DeviceForm.vue";
import DeviceList from "./components/DeviceList.vue";
import EntryScreen from "./components/EntryScreen.vue";
import ModelsDialog from "./components/ModelsDialog.vue";
import StackLight from "./components/StackLight.vue";
import { byUrgency } from "./list";
import { backToList, closeDevice, keepOpen, openDevice, selectedId, wide } from "./selection";
import { play, soundBlocked, soundOn, toggleSound } from "./sound";
import { deviceStatus, headline, moment, statusChange, type Status } from "./status";
import { useDevices, useModels } from "./store";
import { dark, toggleTheme } from "./theme";

const store = useDevices();
const models = useModels();
const toast = useToast();
const top = computed<{ status: Status; text: string }>(() =>
  store.lost
    ? { status: "unknown", text: "Cihazların durumu bilinmiyor" }
    : headline(store.devices),
);
const liveText = computed(() => {
  if (store.lost) return "Sunucuya ulaşılamıyor";
  return store.loaded ? "Canlı" : "Bağlanıyor";
});
/** Ekranda eski bilgi mi var? */
const stale = computed(() => store.loaded && store.lost);
const notice = computed(() => {
  if (stale.value) {
    // Her kaçan cevapta yeniden yazılır, gece yarısı geçince günü de söyler
    const last = moment(store.answeredAt, new Date(store.missedAt));
    return `Sunucuya ulaşılamıyor. Son bilgi ${last}`;
  }
  return soundOn.value && soundBlocked.value ? "Ses için sayfaya bir kez tıkla" : undefined;
});

/** Geniş ekranda sağ taraf boş kalmaz: seçim yoksa en acil cihaz açılır ve orada kalır. */
const chosen = computed(() => store.devices.find(({ id }) => id === selectedId.value));
const suggestedId = ref<number>();
watchEffect(() => {
  if (!store.devices.some(({ id }) => id === suggestedId.value))
    suggestedId.value = byUrgency(store.devices)[0]?.id;
});
const shown = computed(
  () =>
    chosen.value ??
    (wide.value ? store.devices.find(({ id }) => id === suggestedId.value) : undefined),
);

/**
 * Önerilen cihaza dokunan onu seçmiş olur: tablet dönünce de ekranda kalır. Farenin geri düğmesi
 * ve Alt+Sol sayılmaz: seçmek geçmişe kayıt ekler, geri giden o kayda takılırdı.
 */
const keepShown = () => shown.value && !chosen.value && keepOpen(shown.value.id);
function keepTyped({ key, altKey, ctrlKey, metaKey }: KeyboardEvent) {
  if (!altKey && !ctrlKey && !metaKey && !/^(Shift|Browser)/.test(key)) keepShown();
}

/** Odağın durduğu yer ekrandan kalktı mı? */
const focusLost = () => document.activeElement === document.body;

/** Kullanıcı cihaz açıp kapattıkça odak da ekranla taşınır: cihaza ya da geldiği satıra. */
const detail = ref<HTMLElement>();
async function moveFocus(from = "") {
  await nextTick();
  if (!shown.value) {
    const row = document.querySelector<HTMLElement>(`a[href="${from}"]`);
    return (row ?? document.querySelector<HTMLElement>(".row, .state button"))?.focus();
  }
  detail.value?.scrollTo(0, 0);
  if (!wide.value) window.scrollTo(0, 0);
  detail.value?.focus({ preventScroll: true });
}
window.addEventListener("hashchange", ({ oldURL }) => {
  formOpen.value = modelsOpen.value = false; // geri tuşu pencereyi de kapatır
  void moveFocus(new URL(oldURL).hash);
});
function leaveDevice() {
  const from = location.hash;
  backToList();
  if (!selectedId.value) void moveFocus(from); // yoksa tarayıcı geri gidiyor, yukarısı duyar
}

/** Açık cihaz silinince listeye dönülür. Eski bir bağlantıyla gelene ayrıca söylenir. */
watch(
  () => store.devices,
  async (devices, before) => {
    const gone = (list: Device[]) => list.every(({ id }) => id !== selectedId.value);
    if (!selectedId.value || !gone(devices)) return;
    if (gone(before)) toast.add({ severity: "warn", summary: "Bu cihaz artık yok", life: 6000 });
    closeDevice();
    await nextTick();
    // Listede, üst şeritte ya da formda çalışanın odağı elinden alınmaz
    if (focusLost() || document.activeElement?.closest(".pane, .p-confirm-dialog"))
      void moveFocus();
  },
);

const formOpen = ref(false);
const editing = ref<Device>();
function openForm(device?: Device) {
  editing.value = device;
  formOpen.value = true;
}
const modelsOpen = ref(false);
const editedModel = ref<number>();
function openModels(id?: number) {
  editedModel.value = id;
  modelsOpen.value = true;
}
/**
 * Modeller ilk listeyle birlikte alınır. Başka bir ekranda eklenen model burada henüz yoktur, cihazın
 * modeli tanınmayınca yeniden alınır.
 */
watch(
  () =>
    store.loaded &&
    (!models.loaded ||
      store.devices.some(
        ({ modelId }) => modelId && !models.models.some(({ id }) => id === modelId),
      )),
  (missing) => missing && void models.load(),
);

/** Kaydedilen cihazın teşhisi kendiliğinden açılır. */
function afterSave({ id }: Device) {
  if (id === selectedId.value) void moveFocus();
  else openDevice(id);
}

/** Ekranın başında kimse yokken kopan cihaz sağda kendiliğinden açılır. Biri varken bir şey oynamaz. */
const UNATTENDED_MS = 60_000;
let usedAt = Date.now();
for (const use of ["keydown", "pointerdown", "pointermove", "wheel"])
  window.addEventListener(use, () => (usedAt = Date.now()), { capture: true, passive: true });
function showFailed(now: Device[], before: Device[]) {
  if (chosen.value || Date.now() - usedAt < UNATTENDED_MS) return;
  if (document.querySelector(".p-dialog")) return;
  const worked = new Set(before.filter((d) => deviceStatus(d) !== "down").map(({ id }) => id));
  const failed = now.find((d) => worked.has(d.id) && deviceStatus(d) === "down")?.id;
  if (failed === suggestedId.value) return;
  suggestedId.value = failed;
  detail.value?.scrollTo(0, 0);
  if (detail.value?.contains(document.activeElement)) void moveFocus();
}

watch(
  () => store.devices,
  (now, before) => {
    const change = statusChange(before, now);
    if (change === "down" && alreadyKnown(store.commons, before, now)) return;
    if (change) play(change);
    if (change === "down") showFailed(now, before);
  },
);

/** Sekme daralınca yazı görünmez, durumu simge söyler: renk ve işaret birlikte. */
const sign = (color: string, path: string) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><path d="${path}" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  );
const TROUBLE = sign("#b06f00", "M16 7v11m0 7v.01");
const UNKNOWN = sign("#6b7772", "M9 16h14");
const TAB_ICON: Record<Status, string> = {
  down: sign("#d81f26", "M10 10l12 12m0-12L10 22"),
  trying: TROUBLE,
  unread: TROUBLE,
  warn: TROUBLE,
  ok: sign("#2f8a17", "M9 17l5 5 9-12"),
  unknown: UNKNOWN,
  paused: UNKNOWN,
};
watchEffect(() => {
  if (store.entry) return void (document.title = "Giriş - NetWatch");
  const text = store.lost ? liveText.value : store.devices.length && top.value.text;
  document.title = text ? `${text} - NetWatch` : "NetWatch";
});
const tabIcon = computed(() =>
  !store.entry && (store.loaded || store.lost) ? TAB_ICON[top.value.status] : "/favicon.svg",
);
watchEffect(() => {
  document.querySelector<HTMLLinkElement>("link[rel=icon]")!.href = tabIcon.value;
});

/** Sayfa baştan açılır: cihazlardan bellekte de bir şey kalmaz. */
async function leave() {
  try {
    await signOut();
    location.reload();
  } catch (error) {
    const summary = `Çıkış yapılamadı: ${readError(error).message}`;
    toast.add({ severity: "error", summary, life: 6000 });
  }
}

let stop = () => {};
onMounted(() => (stop = store.keepFresh()));
onBeforeUnmount(() => stop());
</script>

<template>
  <div class="app" :class="{ 'in-detail': chosen, 'app-lost': stale }">
    <header class="top">
      <span class="brand">
        <img src="/favicon.svg" alt="" width="26" height="26" />
        NetWatch
      </span>
      <div v-if="store.devices.length" class="overall">
        <StackLight :status="top.status" />
        <h1>{{ top.text }}</h1>
      </div>
      <!-- Kopunca yerine hemen alttaki şerit yazar -->
      <span v-if="!store.lost" class="live" :class="{ 'live-off': !store.loaded }">
        <i aria-hidden="true" />{{ liveText }}
      </span>
      <div class="tools">
        <Button
          :title="soundOn ? 'Sesli uyarı açık' : 'Sesli uyarı kapalı'"
          :icon="soundOn ? 'pi pi-volume-up' : 'pi pi-volume-off'"
          text
          severity="secondary"
          aria-label="Sesli uyarı"
          :aria-pressed="soundOn"
          @click="toggleSound"
        />
        <Button
          :icon="dark ? 'pi pi-sun' : 'pi pi-moon'"
          text
          severity="secondary"
          :aria-label="dark ? 'Açık temaya geç' : 'Koyu temaya geç'"
          @click="toggleTheme"
        />
        <Button
          title="Çıkış yap"
          icon="pi pi-sign-out"
          text
          severity="secondary"
          aria-label="Çıkış yap"
          @click="leave"
        />
        <Button
          v-if="store.devices.length"
          class="add"
          label="Cihaz ekle"
          icon="pi pi-plus"
          outlined
          severity="secondary"
          @click="openForm()"
        />
      </div>
    </header>
    <p v-if="notice" class="notice">{{ notice }}</p>
    <!-- Üst şerit telefonda cihaz açıkken gizlidir, ekran okuyucu haberleri buradan alır -->
    <p class="sr-only" role="status">
      {{ store.devices.length ? `${top.text}.` : "" }} {{ liveText }}
    </p>

    <div v-if="store.devices.length" class="body">
      <DeviceList
        :devices="store.devices"
        :commons="store.commons"
        :shown-id="shown?.id"
        :models="models.models.length"
        @again="moveFocus()"
        @models="openModels()"
      />
      <main
        ref="detail"
        class="pane"
        tabindex="-1"
        aria-labelledby="acik-cihaz"
        @pointerdown.left="keepShown"
        @keydown="keepTyped"
      >
        <div class="backbar">
          <Button
            label="Cihazlar"
            icon="pi pi-chevron-left"
            text
            severity="secondary"
            @click="leaveDevice"
          />
          <span v-if="!store.lost" class="live"><i aria-hidden="true" />{{ liveText }}</span>
        </div>
        <DeviceDetail
          v-if="shown"
          :key="shown.id"
          :device="shown"
          @edit="openForm"
          @model="openModels"
          @closed="focusLost() && moveFocus()"
        />
      </main>
    </div>
    <main v-else-if="store.loaded" class="state">
      <img :src="pcPicture" alt="" width="144" height="144" />
      <strong>Henüz cihaz yok</strong>
      <p>IP adresini ve protokolünü yaz, NetWatch gerisini izlesin.</p>
      <Button label="İlk cihazı ekle" icon="pi pi-plus" @click="openForm()" />
      <Button label="Cihaz modelleri" text @click="openModels()" />
    </main>
    <main v-else class="state">
      <i class="pi pi-spin pi-spinner" aria-hidden="true" />
      <template v-if="store.lost">
        <strong>Sunucuya ulaşılamıyor</strong>
        <p>
          NetWatch'ın çalıştığı bilgisayar açık mı? Bağlantı gelince liste kendiliğinden açılır.
        </p>
      </template>
      <p v-else>Cihazlar yükleniyor</p>
    </main>
  </div>

  <DeviceForm
    v-model:visible="formOpen"
    :device="editing"
    @saved="afterSave"
    @closed="focusLost() && moveFocus()"
  />
  <ModelsDialog v-model:visible="modelsOpen" :edit="editedModel" />
  <ConfirmDialog
    :pt="{ root: { 'aria-describedby': 'onay-sonucu' }, message: { id: 'onay-sonucu' } }"
  />
  <Toast position="bottom-right" />
  <!-- Panelin üstünü örter, altındaki yerinde kalır: oturum bitince yarım kalan form kaybolmaz -->
  <EntryScreen v-if="store.entry" :entry="store.entry" />
</template>
