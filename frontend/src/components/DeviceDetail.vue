<script setup lang="ts">
import Button from "primevue/button";
import type { ToastMessageOptions } from "primevue/toast";
import { useConfirm } from "primevue/useconfirm";
import { useToast } from "primevue/usetoast";
import { computed, nextTick, onBeforeUnmount, onBeforeUpdate, onUpdated, ref, watch } from "vue";
import { readError, type Device, type Reading, type Result, type Target } from "../api";
import pcPicture from "../assets/pc.webp";
import { commonOf, someNames } from "../common";
import { explain, isSnmp, PROTOCOL_LABEL, readSteps, steps, type Step } from "../diagnosis";
import { unreadText } from "../models";
import { explainRead, isReadable, valueText } from "../reading";
import { PICTURE } from "../pictures";
import { wide } from "../selection";
import {
  clock,
  deviceStatus,
  endpoint,
  FAILURE_LIMIT,
  hasAnswered,
  isSlow,
  latency,
  moment,
} from "../status";
import { useDevices, useModels } from "../store";
import Cable from "./Cable.vue";
import CheckHistory from "./CheckHistory.vue";
import CheckList from "./CheckList.vue";
import ReadTest from "./ReadTest.vue";
import SettingSearch from "./SettingSearch.vue";
import StatusMark from "./StatusMark.vue";
import ValueList from "./ValueList.vue";

/** Bir cihaz: bilgisayardan cihaza giden hat, takıldığı yer, sebebi, değerleri ve okuma testi. */
const props = defineProps<{ device: Device }>();
const emit = defineEmits<{ edit: [device: Device]; model: [id: number]; closed: [] }>();

const store = useDevices();
const models = useModels();
const confirm = useConfirm();
const toast = useToast();

const target = computed(() => props.device.target);
const last = computed(() => props.device.last);
const model = computed(() => models.models.find(({ id }) => id === props.device.modelId));
const status = computed(() => deviceStatus(props.device));
const readable = computed(() => isReadable(target.value.protocol));
const diagnosis = computed(
  () => last.value && explain(target.value, last.value, hasAnswered(props.device)),
);
/** Başka cihazlarla birlikte sustuysa ortak sebep. Cihazın kendi teşhisi altında kapalı durur. */
const shared = computed(() => {
  const common = commonOf(store.commons, props.device.id);
  if (!common?.cause) return undefined;
  const { fact, guess, checks } = common.cause;
  const others = common.devices.filter(({ id }) => id !== props.device.id);
  return { cause: `${fact} ${guess}.`, checks, others: someNames(others, 3) };
});

/** Okuma testinin sonucu. Cihazın ayarı değişince eskir. */
const tested = ref<{ target: Target; reading: Reading }>();
watch(
  () => JSON.stringify(target.value),
  () => (tested.value = undefined),
);
/**
 * Hatta görünen test sonucu. Başka Slave ID denendiyse o cihaza aittir. Modelin değerleri testten
 * sonra yeniden okunduysa da hat onları gösterir. Test sonucu kendi kartında kalır.
 */
const own = computed(() => {
  if (!tested.value || tested.value.target.unitId !== target.value.unitId) return undefined;
  const { reading } = tested.value;
  const { valuesReadAt } = props.device;
  const passed = valuesReadAt && Date.parse(valuesReadAt) > Date.parse(reading.access.checkedAt);
  return passed ? undefined : reading;
});
/**
 * Teşhis uzayıp kısalınca altındaki okuma testi yer değiştirir. İçinde yazılıyorsa sayfa da onunla
 * kayar, kutu elin altından kaçmaz. Yazılan yer ekranda değilse kullanıcı başka yere bakıyordur,
 * açık bir seçim listesi de sayfa kayınca kapanır: ikisinde de sayfa yerinde kalır.
 */
const testBox = ref<HTMLElement>();
let heldTop: number | undefined;
onBeforeUpdate(() => {
  const active = document.activeElement!;
  const { top, bottom } = active.getBoundingClientRect();
  const onScreen = bottom > 0 && top < window.innerHeight;
  const held = onScreen && active.ariaExpanded !== "true" && testBox.value?.contains(active);
  heldTop = held ? testBox.value!.getBoundingClientRect().top : undefined;
});
onUpdated(() => {
  if (heldTop === undefined || !testBox.value) return;
  const page = wide.value ? testBox.value.closest("main")! : document.documentElement;
  page.scrollTop += testBox.value.getBoundingClientRect().top - heldTop;
});

/** İzlenmeyen cihazın kontrolü yoktur, ama değeri okunduysa hattı sağlamdır. */
const access = computed(() => last.value ?? (own.value?.read ? own.value.access : null));
const reached = computed(() => Boolean(access.value && !access.value.reason));
/** Son durak: okuma testi yapıldıysa onun, yoksa modelin değerlerinin sonucu. Hepsi okunamadıysa kablo kopuktur. */
const tally = computed(() => {
  const { values } = props.device;
  if (own.value?.read || !values?.length) return undefined;
  return { all: values.length, read: values.filter(({ failure }) => !failure).length };
});
const read = computed(() => {
  if (!reached.value) return null;
  if (tally.value) return { failure: tally.value.read ? null : props.device.values![0].failure };
  return own.value?.read ?? null;
});

/** Son kontrolde okunamayan değerler. İlkinin sebebi teşhiste yazar. */
const unread = computed(() => {
  const { values } = props.device;
  const failed = values?.filter(({ failure }) => failure) ?? [];
  if (!last.value || last.value.reason || !failed.length) return undefined;
  const [{ name, failure, detail }] = failed;
  const { cause, checks } = explainRead(target.value, failure!);
  // Açıklanan değerin ardından okuma durduysa sebebi de yazılır, sonrakilerin hiçbiri sorulmamıştır
  const skipped = failure !== "NOT_ASKED" && failed.find((value) => value.failure === "NOT_ASKED");
  const rest = skipped !== failed.at(-1) ? " ve sonrası" : "";
  return {
    cause: failed.length > 1 ? `${name}: ${cause}` : cause, // tek değerin adı başlıkta yazar
    checks,
    detail,
    skipped: skipped ? `${skipped.name}${rest} sorulmadı: ${skipped.detail}` : null,
    all: failed.length === values!.length,
  };
});

const path = computed(() =>
  readable.value
    ? readSteps(target.value, access.value, read.value)
    : steps(target.value, access.value),
);
const cut = computed(() => path.value.findIndex((step) => step.status === "fail"));

/** Kısa değer hattın üstünde yazar, uzunu sonuçta okunur. */
const value = computed(() => {
  if (tally.value)
    return tally.value.read < tally.value.all
      ? `${tally.value.read}/${tally.value.all} okundu`
      : undefined;
  if (!own.value?.read || own.value.read.failure) return undefined;
  const text = valueText(own.value.read);
  return text.length <= 12 ? text : undefined;
});
function word({ status }: Step, i: number): string {
  if (status === "fail") return "Takıldı";
  if (readable.value && i === path.value.length - 1 && reached.value)
    return status === "ok" ? (value.value ?? "Okundu") : "Okunmadı";
  return status === "ok" ? "Tamam" : "Bakılmadı";
}

/**
 * Geniş ekranda altı sütun vardır: bilgisayar, dört durak, cihaz. Değer okuma hep son duraktadır.
 * SNMP'de port ve protokol tek adımdır, iki yer kaplar.
 */
const column = (i: number) => {
  if (readable.value && i === path.value.length - 1) return "5";
  return isSnmp(target.value.protocol) && i === 1 ? "3 / span 2" : `${i + 2}`;
};
/** Telefonda her bölüm hattın kendi durağının altına girer. */
const diagnosisOrder = computed(() => {
  if (unread.value) return path.value.length - 1;
  if (cut.value >= 0 && last.value?.reason) return cut.value;
  return last.value ? path.value.length - (readable.value ? 2 : 1) : -1;
});

const readFailed = computed(() => readable.value && cut.value === path.value.length - 1);

const slow = computed(() => isSlow(props.device) && !last.value?.reason && !unread.value);
const title = computed(() => {
  if (unread.value) return unreadText(props.device);
  return slow.value ? "Cihaz yavaş cevap veriyor" : diagnosis.value?.title;
});
/** Teşhisin rengi. Okunamayan değer, hat da orada kopuksa kırmızıdır. */
const tone = computed(() => {
  if (!access.value) return undefined;
  if (unread.value) return unread.value.all && readFailed.value ? "fail" : "warn";
  if (!reached.value) return "fail";
  return slow.value ? "warn" : "good";
});
/** Telefonda yer değerlere kalsın: her şey yolundaysa bunu zaten hat ve cihazın durumu söyler. */
const quiet = computed(
  () => last.value && props.device.enabled && tone.value === "good" && props.device.values?.length,
);

const cable = ref<InstanceType<typeof Cable>>();
const checking = ref(false);
/** Ekran okuyucu "Şimdi dene"nin sonucunu buradan okur. Sonraki kontrolde eskir. */
const outcome = ref("");
watch(
  () => last.value?.checkedAt,
  () => (outcome.value = ""),
);

/**
 * Hata kapatılana kadar durur, yeni deneme ya da sayfadan çıkmak kaldırır. Çıktıktan sonra gelen
 * hata başka bir sayfada görünür: cihazın adı yazar, kendiliğinden gider.
 */
let shownError: ToastMessageOptions | undefined;
let left = false;
function clearError() {
  if (shownError) toast.remove(shownError);
  shownError = undefined;
}
function showError(error: unknown) {
  clearError();
  const summary = `${props.device.name}: ${readError(error).message}`;
  shownError = { severity: "error", summary, life: left ? 6000 : undefined };
  toast.add(shownError);
}

/** Son kontrolün takıldığı adım. Okuma testi sayılmaz. */
const stuck = computed(
  () =>
    last.value && steps(target.value, last.value).find(({ status }) => status === "fail")?.label,
);
/** Telefonda teşhis ekranın dışında kalabilir: denemenin sonucu düğmelerin üstünde de yazar. */
const attempt = ref<{ kind: "ok" | "warn" | "down"; text: string }>();
let attemptTimer: number | undefined;
function showAttempt({ checkedAt, reason }: Result, stuckBefore?: string | null) {
  const again = stuck.value === stuckBefore ? "yine " : "";
  const say = (kind: "ok" | "warn" | "down", text: string) =>
    (attempt.value = { kind, text: `${clock(checkedAt)} denendi, ${text}` });
  if (stuck.value) say("down", `${again}${stuck.value} adımında takıldı`);
  else if (reason) say("down", "kontrol yapılamadı");
  else if (unread.value) say("warn", unreadText(props.device)!);
  else say("ok", "cihaz cevap verdi");
  attemptTimer = window.setTimeout(() => (attempt.value = undefined), 6000);
}

async function check() {
  if (checking.value) return;
  checking.value = true;
  clearError();
  window.clearTimeout(attemptTimer);
  attempt.value = undefined;
  outcome.value = "Deneniyor";
  cable.value?.sendSignal();
  const before = { at: last.value?.checkedAt, stuck: stuck.value };
  try {
    await store.check(props.device.id);
    await nextTick();
    outcome.value = "";
    // Liste yenilenemediyse ekrandaki hâlâ eski kontroldür
    if (last.value && last.value.checkedAt !== before.at) {
      outcome.value = title.value ?? "";
      showAttempt(last.value, before.stuck);
    }
  } catch (error) {
    outcome.value = "";
    showError(error);
  } finally {
    checking.value = false;
  }
}

function askRemove() {
  const { id, name } = props.device;
  confirm.require({
    header: `${name} silinsin mi?`,
    message: "Geçmiş sonuçları da silinir. Geri alınamaz.",
    acceptLabel: "Sil",
    rejectLabel: "Vazgeç",
    acceptClass: "p-button-danger",
    rejectClass: "p-button-text p-button-secondary",
    defaultFocus: "reject",
    accept: async () => {
      clearError();
      try {
        await store.remove(id);
      } catch (error) {
        showError(error);
      }
    },
  });
}
onBeforeUnmount(() => {
  left = true;
  confirm.close();
  clearError();
  window.clearTimeout(attemptTimer);
});
</script>

<template>
  <article class="device">
    <header class="who">
      <div class="who-name">
        <h2 id="acik-cihaz">{{ device.name }}</h2>
        <StatusMark :status />
      </div>
      <div class="actions">
        <Button
          :label="checking ? 'Deneniyor' : 'Şimdi dene'"
          icon="pi pi-refresh"
          :loading="checking"
          :disabled="!device.enabled"
          @click="check"
        />
        <Button
          label="Düzenle"
          icon="pi pi-pencil"
          outlined
          severity="secondary"
          :aria-label="`${device.name} cihazını düzenle`"
          @click="emit('edit', device)"
        />
        <Button
          title="Sil"
          icon="pi pi-trash"
          outlined
          severity="danger"
          :aria-label="`${device.name} cihazını sil`"
          @click="askRemove"
        />
        <!-- Ekran okuyucuya aşağıdaki gizli satır söyler -->
        <p v-if="attempt" class="attempt" :class="`is-${attempt.kind}`" aria-hidden="true">
          {{ attempt.text }}
        </p>
      </div>
      <dl class="facts">
        <div>
          <dt>Adres</dt>
          <dd class="mono">{{ endpoint(target) }}</dd>
        </div>
        <div>
          <dt>Protokol</dt>
          <dd>{{ PROTOCOL_LABEL[target.protocol] }}</dd>
        </div>
        <div v-if="target.unitId !== null">
          <dt>Slave ID</dt>
          <dd>{{ target.unitId }}</dd>
        </div>
        <div v-if="model">
          <dt>Model</dt>
          <dd>{{ model.name }}</dd>
        </div>
        <div>
          <dt>Son kontrol</dt>
          <dd>{{ last ? moment(last.checkedAt) : "–" }}</dd>
        </div>
      </dl>
    </header>

    <div class="line" :class="{ 'line-unread': !readable, 'line-slow': slow }">
      <Cable
        ref="cable"
        :steps="path"
        :readable
        :unread="Boolean(unread)"
        :tested="Boolean(device.modelId && own?.read)"
      />
      <div class="end end-pc">
        <img :src="pcPicture" alt="" width="136" height="136" />
        <span>NetWatch</span>
      </div>
      <ol aria-label="Bağlantı adımları">
        <li
          v-for="(step, i) in path"
          :key="step.label"
          class="step"
          :class="[
            `step-${step.status}`,
            { 'step-partial': unread && tally?.read && i === path.length - 1 },
          ]"
          :style="{ '--column': column(i), order: i * 2 }"
        >
          <span class="step-text">
            <span class="step-name">
              <i v-if="step.status === 'fail'" class="pi pi-times" aria-hidden="true" />
              {{ step.label }}
            </span>
            <span class="step-word">{{ word(step, i) }}</span>
          </span>
          <span class="knot" />
        </li>
      </ol>
      <div class="end end-device" :class="{ 'end-dark': cut >= 0 || !reached }">
        <img :src="PICTURE[target.protocol]" alt="" width="136" height="136" />
        <span class="mono">{{ target.address }}</span>
      </div>

      <section
        class="diagnosis"
        :class="[tone && `diagnosis-${tone}`, { 'diagnosis-quiet': quiet }]"
        :style="{ order: diagnosisOrder * 2 + 1 }"
        aria-label="Teşhis"
      >
        <template v-if="last && diagnosis">
          <h3>{{ title }}</h3>
          <template v-if="unread">
            <p class="cause">{{ unread.cause }}</p>
            <CheckList :checks="unread.checks" />
          </template>
          <!-- Değeri okunamayan cihaz ayrıca yavaş da olabilir -->
          <p v-if="unread ? isSlow(device) : !last.reason" class="cause">
            Cevap süresi {{ latency(last.latencyMs) }}.
            <template v-if="isSlow(device) && device.latencyWarnMs">
              Yavaş sınırı {{ latency(device.latencyWarnMs) }}.
            </template>
          </p>
          <p v-if="unread?.detail" class="soft">{{ unread.detail }}</p>
          <p v-if="unread?.skipped" class="soft">{{ unread.skipped }}</p>
          <template v-if="last.reason">
            <p class="cause">{{ shared?.cause ?? diagnosis.cause }}</p>
            <!-- NetWatch'ın kendi hatası sayılmaz -->
            <p v-if="status !== 'down' && last.reason !== 'CHECK_FAILED'" class="soft">
              Üst üste {{ device.consecutiveFailures }} kontrol başarısız.
              {{ FAILURE_LIMIT }} olunca cihaz erişilemiyor sayılır.
            </p>
            <CheckList :checks="shared?.checks ?? diagnosis.checks" />
            <p v-if="last.detail" class="soft">{{ last.detail }}</p>
            <template v-if="shared">
              <p class="soft">Aynı durumdaki cihazlar: {{ shared.others }}.</p>
              <details class="more">
                <summary>
                  <i class="pi pi-chevron-down" aria-hidden="true" />
                  Sorun yalnız bu cihazdaysa
                </summary>
                <p class="cause">{{ diagnosis.cause }}</p>
                <CheckList :checks="diagnosis.checks" />
              </details>
            </template>
          </template>
        </template>
        <SettingSearch
          v-if="target.protocol === 'MODBUS_TCP'"
          :device
          :quiet="Boolean(shared) && hasAnswered(device)"
          @ask="cable?.sendSignal()"
          @closed="emit('closed')"
        />
        <p v-if="!device.enabled" class="cause">
          Bu cihaz izlenmiyor. Düzenle'ye bas, Düzenli olarak izle'yi aç.
        </p>
        <p v-else-if="!last" class="cause">Kontrol sırada.</p>
      </section>

      <ValueList
        v-if="readable && device.modelId"
        class="read"
        :class="unread && `read-${tone}`"
        :style="{ order: path.length * 2 - 1 }"
        :device
        @model="emit('model', $event)"
      />
      <CheckHistory :device />
      <!-- Model eklenince yalnızca yeri değişir: aynı kutu kalır, yazılanlar ve odak kaybolmaz -->
      <div
        v-if="readable"
        ref="testBox"
        :class="device.modelId ? 'test' : ['read', { 'read-fail': readFailed }]"
        :style="{ order: device.modelId ? 70 : path.length * 2 - 1 }"
      >
        <ReadTest :key="target.protocol" v-model="tested" :device />
      </div>
      <p class="sr-only" role="status">{{ outcome }}</p>
    </div>
  </article>
</template>
