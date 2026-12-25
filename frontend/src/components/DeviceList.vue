<script setup lang="ts">
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import {
  computed,
  nextTick,
  onBeforeUpdate,
  onUpdated,
  reactive,
  ref,
  shallowRef,
  watch,
} from "vue";
import type { Device } from "../api";
import { someNames, type Common } from "../common";
import { explain, PROTOCOL_LABEL, steps } from "../diagnosis";
import {
  blocks,
  dropTimes,
  groups,
  matches,
  needsCare,
  type Block,
  type DropTimes,
  type Filter,
} from "../list";
import { unreadText } from "../models";
import { PICTURE } from "../pictures";
import { deviceHash, selectedId, wide } from "../selection";
import {
  deviceStatus,
  endpoint,
  FAILURE_LIMIT,
  isSlow,
  latency,
  moment,
  STATUS_LABEL,
  type Status,
} from "../status";
import MiniLine from "./MiniLine.vue";
import StatusMark from "./StatusMark.vue";

const props = defineProps<{
  devices: Device[];
  commons: Common[];
  shownId?: number;
  models: number;
}>();
/** Zaten açık olan cihaza basıldı: adres değişmez, tarayıcı da haber vermez. */
const emit = defineEmits<{ again: []; models: [] }>();
const press = (device: Device) => device.id === selectedId.value && emit("again");

const query = ref("");
const filter = ref<Filter>("all");
/** Birkaç cihaz zaten bir bakışta görülür, süzgeç yer kaplamasın. */
const searchable = computed(() => props.devices.length > 3);
watch(searchable, () => {
  query.value = "";
  filter.value = "all";
});

const matched = computed(() => props.devices.filter((device) => matches(device, query.value)));
const filters = computed<{ value: Filter; label: string; count: number }[]>(() => {
  const care = matched.value.filter(needsCare).length;
  return [
    { value: "all", label: "Hepsi", count: matched.value.length },
    { value: "care", label: "Sorunlu", count: care },
    { value: "fine", label: "Diğerleri", count: matched.value.length - care },
  ];
});

/** Uyuyan bilgisayar açılınca ya da sunucu dönünce kopma anı bilinmez, uydurulmaz. */
const SEEN_MS = 120_000;
let seenAt = Date.now();
const dropped = shallowRef<DropTimes>(new Map());
watch(
  () => props.devices,
  (now, before) => {
    const seen = Date.now() - seenAt < SEEN_MS;
    seenAt = Date.now();
    dropped.value = dropTimes(dropped.value, seen ? before : [], now, seenAt);
  },
);
const dropText = (time: number) =>
  time && moment(new Date(time).toISOString()).replace(/(:\d\d):\d\d$/, "$1");

/** Kalabalık listede sorunsuz satırlar resimsiz ve kablosuz, tek satırdır. */
const crowded = computed(() => props.devices.length > 12);

function view({ devices, common }: Block, status: Status) {
  const [device] = devices;
  const shared = devices.length > 1 ? common : undefined;
  const spread = devices.some(({ target }) => endpoint(target) !== endpoint(device.target));
  const mixed = devices.some(({ target }) => target.protocol !== device.target.protocol);
  const times = devices.map(({ id }) => dropped.value.get(id) ?? 0);
  const path = steps(device.target, device.last);
  const own = device.last?.reason
    ? explain(device.target, device.last).title
    : status === "unread" && unreadText(device) + (isSlow(device) ? ", cevap da yavaş" : "");
  const reason = common?.cause?.guess ?? own;
  return {
    key: shared?.key ?? device.id,
    title: shared?.title,
    device,
    devices,
    names: spread && someNames(devices, 2), // ortak satırdakilerin adresi aynıysa o yazar
    picture: PICTURE[mixed ? "PING" : device.target.protocol],
    pictureText: mixed ? "" : PROTOCOL_LABEL[device.target.protocol],
    path,
    stuckAt: path.find((step) => step.status === "fail")?.label,
    reason,
    short: crowded.value && !reason && ["ok", "paused"].includes(status),
    dropText: dropText(Math.min(...times)), // ortak satırda birinin anı bilinmiyorsa yazılmaz
    place: `${status} ${needsCare(device)} ${Math.max(...times)}`, // sırayı addan önce belirleyenler
  };
}
const sections = computed(() =>
  groups(props.devices, filter.value, query.value, dropped.value).map(({ status, devices }) => ({
    status,
    count: devices.length,
    rows: blocks(devices, props.commons).map((block) => view(block, status)),
  })),
);
const found = computed(() => sections.value.reduce((sum, { count }) => sum + count, 0));
const elsewhere = computed(
  () =>
    query.value.trim() &&
    !found.value &&
    matched.value.length &&
    `Burada yok, ${matched.value.length} cihaz başka süzgeçte.`,
);

/**
 * Ortak satır aramada açıktır. Seçilen cihazı içine alan da açılır ve başka cihaza basılınca açık
 * kalır, yoksa basılan satır kayardı. Elle kapatılan, arama ya da seçim değişene dek kapalıdır.
 */
const chosen = reactive(new Map<string | number, boolean>());
const isOpen = ({ key }: { key: string | number }) =>
  chosen.get(key) ?? Boolean(query.value.trim());
const holds = (devices: Device[], wanted?: number | null) =>
  devices.some(({ id }) => id === wanted);
const holder = computed(
  () =>
    sections.value
      .flatMap(({ rows }) => rows)
      .find(({ title, devices }) => title && holds(devices, selectedId.value))?.key,
);
watch(
  [query, selectedId, holder],
  ([, , holding]) => {
    for (const [key, open] of chosen) if (!open) chosen.delete(key);
    if (holding) chosen.set(holding, true);
  },
  { immediate: true },
);

const list = ref<HTMLElement>();
const box = ref<HTMLElement>();
const find = (selector: string) => list.value?.querySelector<HTMLElement>(selector);
const idsOf = (devices: Device[]) => devices.map(({ id }) => id).join(" ");
/** Cihaz ortak satıra girmiş ya da ondan çıkmış olsa da satırını bulur. */
const rowOf = (ids: string) =>
  find(`[data-ids="${ids}"]`) ?? find(`[data-ids~="${ids.split(" ")[0]}"]`);

/**
 * Durumu değişen cihazın satırı başka yere taşınır, klavye odağı da onunla gider. Satır süzgeçten
 * düştüyse odak süzgeçte kalır. Farenin altındaki satır ise yerinde durur, liste onun için kayar:
 * tam basarken altına başka cihaz gelmesin. Yeri kendi durumu yüzünden değişen satırın peşinden
 * gidilmez, öbür arızalar ekrandan çıkardı.
 */
const mouse = matchMedia("(hover: hover)");
const hovered = () => (mouse.matches ? find("[data-ids]:hover") : undefined);
const placeOf = (row: HTMLElement) => row.closest<HTMLElement>("[data-place]")?.dataset.place;
let focused: string | undefined;
let held: { row: HTMLElement; place?: string; top: number } | undefined;
onBeforeUpdate(() => {
  const active = document.activeElement;
  focused = box.value?.contains(active)
    ? (active!.closest<HTMLElement>("[data-ids]")?.dataset.ids ?? "")
    : undefined;
  const row = hovered();
  held = row ? { row, place: placeOf(row), top: row.getBoundingClientRect().top } : undefined;
});
onUpdated(() => {
  if (held?.row.isConnected && placeOf(held.row) === held.place)
    box.value!.scrollTop += held.row.getBoundingClientRect().top - held.top;
  if (focused === undefined || document.activeElement !== document.body) return;
  ((focused && rowOf(focused)) || find("[aria-pressed=true]"))?.focus({ preventScroll: true });
});

/** Aranınca ya da süzülünce ilk sonuç görünür. Telefonda bütün sayfa kayar, orada da öyle. */
watch([query, filter], async () => {
  await nextTick();
  box.value!.scrollTop = 0;
  const search = find(".search");
  if (search && box.value!.getBoundingClientRect().top < search.getBoundingClientRect().bottom)
    box.value!.scrollIntoView();
});

/** Satırın orta noktası kutununkinden ne kadar uzakta? Bütünüyle görünüyorsa 0. */
function offCentre(row: HTMLElement) {
  const { top, bottom } = row.getBoundingClientRect();
  const area = box.value!.getBoundingClientRect();
  const seen = top >= area.top + 36 && bottom <= area.bottom + 1; // üstte yapışkan bölüm başlığı var
  return seen ? 0 : (top + bottom - area.top - area.bottom) / 2;
}
/**
 * Bağlantıyla ya da kaydedince açılan cihazın satırı görünmüyorsa ortaya gelir. İlk kontrolü bitince
 * satır yer değiştirir. O sırada ekrandaysa ve fare listede değilse bir kez daha ortaya gelir.
 */
const shown = computed(() => props.devices.find(({ id }) => id === props.shownId));
watch(
  [
    () => shown.value?.id,
    () => shown.value?.name,
    () => shown.value && deviceStatus(shown.value) === "unknown",
  ],
  async ([id, name, unknown], [oldId, oldName, wasUnknown]) => {
    const before = find("[aria-current]");
    const checked = wasUnknown && !unknown && id === oldId && name === oldName;
    if (checked && (hovered() || !before || offCentre(before))) return;
    await nextTick();
    const row = find("[aria-current]");
    if (wide.value && row && row !== hovered()) box.value!.scrollTop += offCentre(row);
  },
  { immediate: true },
);
</script>

<template>
  <nav ref="list" class="list" aria-label="Cihazlar">
    <div v-if="searchable" class="list-tools">
      <div class="search">
        <i class="pi pi-search" aria-hidden="true" />
        <InputText
          v-model="query"
          type="search"
          aria-label="Cihaz ara"
          placeholder="Ad, adres ya da Slave ID ara"
          autocomplete="off"
          @keydown.enter="query.trim() && find('a.row')?.click()"
        />
      </div>
      <p class="sr-only" role="status">
        {{ elsewhere || (query.trim() && `${found} cihaz bulundu`) }}
      </p>
      <div class="filters" role="group" aria-label="Süz">
        <button
          v-for="{ value, label, count } in filters"
          :key="value"
          :aria-pressed="filter === value"
          @click="filter = value"
        >
          {{ label }} {{ count }}
        </button>
      </div>
    </div>

    <div ref="box" class="groups">
      <section v-for="{ status, count, rows } in sections" :key="status">
        <h2 class="group-head">
          <StatusMark :status />
          <span class="soft">{{ count }}</span>
        </h2>
        <ul>
          <li v-for="row in rows" :key="row.key" :data-place="row.place">
            <component
              :is="row.title ? 'button' : 'a'"
              class="row"
              :class="{ 'row-short': row.short }"
              :data-ids="idsOf(row.devices)"
              :aria-current="
                (holds(row.devices, shownId) && !(row.title && isOpen(row))) || undefined
              "
              v-bind="
                row.title ? { 'aria-expanded': isOpen(row) } : { href: deviceHash(row.device.id) }
              "
              @click="row.title ? chosen.set(row.key, !isOpen(row)) : press(row.device)"
            >
              <img
                v-if="!row.short"
                :src="row.picture"
                :alt="row.pictureText"
                width="44"
                height="44"
              />
              <span class="row-who">
                <span class="row-name">{{ row.title || row.device.name }}</span>
                <span class="row-address">
                  <span v-if="row.names">{{ row.names }}</span>
                  <span v-else class="mono">{{ endpoint(row.device.target) }}</span>
                  <span v-if="!row.title && row.device.target.unitId !== null">
                    Slave ID {{ row.device.target.unitId }}
                  </span>
                </span>
              </span>
              <span class="row-line">
                <MiniLine v-if="!row.short" :steps="row.path" />
                <span v-if="row.stuckAt" class="is-down">
                  <span class="sr-only">Takılan adım:</span> {{ row.stuckAt }}
                </span>
                <span
                  v-else-if="row.device.last?.latencyMs != null"
                  :class="isSlow(row.device) ? 'is-warn' : 'is-ok'"
                >
                  {{ latency(row.device.last.latencyMs) }}
                </span>
              </span>
              <span
                v-if="row.reason"
                class="row-reason"
                :class="{ 'is-unread': !row.device.last?.reason }"
              >
                {{ row.reason }}
                <span v-if="status !== 'down' && row.device.consecutiveFailures" class="soft">
                  ({{ row.device.consecutiveFailures }}/{{ FAILURE_LIMIT }})
                </span>
              </span>
              <span v-if="row.dropText" class="row-more soft">Koptu: {{ row.dropText }}</span>
              <span class="sr-only">{{ STATUS_LABEL[status] }}</span>
              <span v-if="row.title" class="row-more row-toggle">
                <i
                  class="pi"
                  :class="isOpen(row) ? 'pi-chevron-up' : 'pi-chevron-down'"
                  aria-hidden="true"
                />
                {{ isOpen(row) ? "Cihazları gizle" : "Cihazları göster" }}
              </span>
            </component>
            <ul v-if="row.title && isOpen(row)">
              <li v-for="device in row.devices" :key="device.id">
                <a
                  class="row row-short row-inner"
                  :data-ids="device.id"
                  :href="deviceHash(device.id)"
                  :aria-current="device.id === shownId || undefined"
                  @click="press(device)"
                >
                  <span class="row-who">
                    <span class="row-name">{{ device.name }}</span>
                    <span v-if="row.names" class="row-address mono">
                      {{ endpoint(device.target) }}
                    </span>
                  </span>
                  <span v-if="device.target.unitId !== null" class="soft">
                    Slave ID {{ device.target.unitId }}
                  </span>
                </a>
              </li>
            </ul>
          </li>
        </ul>
      </section>
      <p v-if="!sections.length" class="none">
        <template v-if="elsewhere">
          {{ elsewhere }}
          <Button class="small" label="Hepsinde göster" text @click="filter = 'all'" />
        </template>
        <template v-else>
          {{ query.trim() ? "Aramaya uyan cihaz yok." : "Bu süzgeçte cihaz yok." }}
        </template>
      </p>
    </div>
    <Button
      class="models-button"
      :label="`Cihaz modelleri ${models || ''}`"
      icon="pi pi-list"
      text
      severity="secondary"
      @click="emit('models')"
    />
  </nav>
</template>
