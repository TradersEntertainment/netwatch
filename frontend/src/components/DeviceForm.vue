<script setup lang="ts">
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import InputSwitch from "primevue/inputswitch";
import InputText from "primevue/inputtext";
import SelectButton from "primevue/selectbutton";
import { computed, nextTick, ref, watch } from "vue";
import {
  readError,
  tryTarget,
  type Device,
  type DeviceInput,
  type Protocol,
  type Result,
  type Target,
} from "../api";
import { explain, isSnmp, PROTOCOL_LABEL } from "../diagnosis";
import { focusFirstError } from "../focus";
import { modelKind } from "../models";
import { wide } from "../selection";
import { hasAnswered } from "../status";
import { useDevices, useModels } from "../store";
import Choice from "./Choice.vue";
import FormField from "./FormField.vue";
import NumberInput from "./NumberInput.vue";
import ResultCard from "./ResultCard.vue";

const props = defineProps<{ device?: Device }>();
const emit = defineEmits<{ saved: [device: Device]; closed: [] }>();
const visible = defineModel<boolean>("visible", { required: true });

const store = useDevices();
const models = useModels();

const DEFAULT_PORT: Record<Protocol, number | null> = {
  PING: null,
  TCP: 80,
  MODBUS_TCP: 502,
  SNMP_V1: 161,
  SNMP_V2C: 161,
};
const PROTOCOLS = Object.entries(PROTOCOL_LABEL).map(([value, label]) => ({ value, label }));

const blank = (): DeviceInput => ({
  name: "",
  target: {
    address: "",
    protocol: "MODBUS_TCP",
    port: DEFAULT_PORT.MODBUS_TCP,
    unitId: 1,
    community: "public",
    timeoutMs: 3000,
  },
  modelId: null,
  intervalSeconds: 30,
  latencyWarnMs: null,
  enabled: true,
});

/** Kaydedilmeden kapanan "Cihaz ekle" formu burada kalır: yanlış basılan bir tuş yazılanı silmez. */
let draft = blank();
const restored = ref(false);

const form = ref(draft);
const errors = ref<Record<string, string>>({});
const failure = ref(""); // bir kutuya ait olmayan hata
const busy = ref<"try" | "save">();
const formBox = ref<HTMLElement>();
const outcome = ref<HTMLElement>();
const tried = ref<{ target: Target; result: Result }>();
const more = ref(false); // "Diğer ayarlar" açık mı?
const modelsFailed = ref(false); // liste istendi ama gelmedi

/** Her iş sıra alır. Pencere kapanınca, form boşalınca ya da yeni iş başlayınca eskisi önemsizdir. */
let turn = 0;

watch(visible, (open) => {
  turn++;
  busy.value = undefined;
  if (!open) return;
  void models.load().then(() => (modelsFailed.value = !models.loaded));
  errors.value = {};
  failure.value = "";
  tried.value = undefined;
  form.value = draft;
  restored.value = !props.device && JSON.stringify(draft) !== JSON.stringify(blank());
  if (props.device) {
    const { name, target, modelId, intervalSeconds, latencyWarnMs, enabled } = props.device;
    form.value = {
      name,
      // Bu protokolün kullanmadığı alanlar boştur, protokol değişirse diye doldurulur
      target: {
        ...target,
        unitId: target.unitId ?? 1,
        community: isSnmp(target.protocol) ? "" : "public", // kayıtlısı gelmez, boş kalırsa değişmez
      },
      modelId,
      intervalSeconds,
      latencyWarnMs,
      enabled,
    };
  }
  more.value = !form.value.enabled || form.value.latencyWarnMs !== null;
});

async function clear() {
  turn++;
  busy.value = undefined;
  form.value = draft = blank();
  errors.value = {};
  failure.value = "";
  restored.value = false;
  await nextTick();
  formBox.value?.querySelector("input")?.focus(); // basılan düğme ekrandan kalktı
}

const protocol = computed({
  get: () => form.value.target.protocol,
  set: (next: Protocol) => {
    const { target } = form.value;
    const sameKind = modelKind(next) && modelKind(next) === modelKind(target.protocol);
    target.protocol = next;
    if (sameKind) return; // SNMP'nin sürümü değişince port, community ve model aynı kalır
    target.port = DEFAULT_PORT[next];
    form.value.modelId = null;
  },
});

/** Seçim kutusu boş değeri seçenek saymıyor, "Model yok" bu yüzden 0'dır. */
const NO_MODEL = { value: 0, label: "Model yok, yalnızca erişime bak" };
const fitting = computed(() =>
  models.models.filter(({ kind }) => kind === modelKind(protocol.value)),
);
const modelChoices = computed(() => [
  NO_MODEL,
  ...fitting.value.map(({ id, name }) => ({ value: id, label: name })),
]);
/** Cihazın modeli bu arada silindiyse seçenek kalmasa da kutu durur, yoksa seçim kaldırılamaz. */
const canChoose = computed(
  () => models.loaded && (fitting.value.length > 0 || form.value.modelId !== null),
);
const modelId = computed({
  get: () => form.value.modelId ?? NO_MODEL.value,
  // Seçilecek model yoksa 0 kalır: boş olsaydı kutu, odak üzerindeyken ekrandan kalkardı
  set: (next: number) => (form.value.modelId = next || (fitting.value.length ? null : 0)),
});
const modelHint = computed(() => {
  if (canChoose.value) return "Seçersen modelin değerleri her kontrolde kendiliğinden okunur.";
  if (models.loaded)
    return "Bu protokol için model yok. Cihazı kaydet, değerlerini sonra eklersin.";
  if (!modelsFailed.value) return "Modeller yükleniyor.";
  return `Model listesi alınamadı.${form.value.modelId ? " Cihazın modeli aynı kalır." : ""}`;
});

/** "Diğer ayarlar" kapalıyken de ne seçili olduğu görünür. */
const rhythm = computed(() => {
  const { enabled, intervalSeconds, target } = form.value;
  if (!enabled) return "izlenmiyor";
  return `${intervalSeconds ?? "–"} sn'de bir, en çok ${target.timeoutMs ?? 3000} ms bekle`;
});

/** Yalnızca protokolün kullandığı alanlar gider: görünmeyen kutudaki yanlış düzeltilemez. */
function target(): Target {
  const all = form.value.target;
  return {
    ...all,
    port: all.protocol === "PING" ? null : all.port,
    unitId: all.protocol === "MODBUS_TCP" ? all.unitId : null,
    community: (isSnmp(all.protocol) && all.community?.trim() && all.community) || null,
  };
}

/** Bekleme süresi dışında aynıysa soru aynı yere gider. Sunucu da böyle sayar. */
const place = (target?: Target) =>
  JSON.stringify({ ...target, community: target?.community ?? undefined, timeoutMs: 0 });

/** Kutulardaki ayar düzenlenen cihazın kayıtlı ayarıysa o cihaz */
const saved = computed(() =>
  place(target()) === place(props.device?.target) ? props.device : undefined,
);
/** Kayıtlı community yalnızca kayıtlı adrese yollanır. Sunucu da böyle sayar. */
const communityNote = computed(() => {
  const { device } = props;
  if (!device || !isSnmp(device.target.protocol)) return {};
  const { address, port } = form.value.target;
  const same = address.trim() === device.target.address && port === device.target.port;
  return same
    ? { hint: "Boş bırakırsan değişmez.", placeholder: "Kayıtlı" }
    : { hint: "Adres ya da port değişti, yeniden yaz." };
});
const worked = computed(() => saved.value !== undefined && hasAnswered(saved.value));

/**
 * Önce bakılacak kutu: denemeye, yoksa düzenlenen cihazın son kontrolüne göre.
 * Bu ayarla cevap verdiği bilinen cihazda yoktur, ayar değişince kalkar.
 */
const suspect = computed(() => {
  const result = tried.value?.result ?? saved.value?.last;
  return result ? explain(target(), result, worked.value).fix : undefined;
});
const note = (name: NonNullable<typeof suspect.value>) => ({
  error: errors.value[name],
  ...(suspect.value === name && { hint: "Önce bunu kontrol et.", class: "suspect" }),
});

/** Sonuç yalnızca denenen adres içindir. Form değişince ekrandan kalkar. */
watch(
  () => form.value.target,
  () => (tried.value = undefined),
  { deep: true },
);

/** Kaydetmek, süren denemenin bitmesini beklemez. */
async function run(kind: "try" | "save", action: (current: () => boolean) => Promise<void>) {
  if (busy.value === "save" || busy.value === kind) return;
  const mine = ++turn;
  const current = () => mine === turn;
  busy.value = kind;
  errors.value = {};
  failure.value = "";
  try {
    await action(current);
  } catch (error) {
    if (!current()) return;
    const { message, fields } = readError(error);
    errors.value = fields;
    if (!Object.keys(fields).length) failure.value = message;
    if (fields.modelId) void models.load(); // model silinmiş olabilir, seçeneklerden de çıksın
    if (fields.intervalSeconds || fields.timeoutMs || fields.latencyWarnMs) more.value = true;
    void focusFirstError(formBox.value);
  } finally {
    if (current()) busy.value = undefined;
  }
}

const attempt = () =>
  run("try", async (current) => {
    tried.value = undefined;
    const asked = target();
    const result = await tryTarget(asked, props.device?.id);
    if (!current()) return;
    // Cevap beklerken form değiştiyse sonuç artık ekrandaki adrese ait değil
    if (JSON.stringify(asked) !== JSON.stringify(target())) return;
    tried.value = { target: asked, result };
    await nextTick();
    outcome.value?.scrollIntoView({ block: "nearest" }); // telefonda ekranın altında kalıyor
    // İkisi birden sığmıyorsa düzeltilecek kutu görünür kalır, sonucun sonu aşağıdadır
    formBox.value?.querySelector(".suspect")?.scrollIntoView({ block: "nearest" });
  });

const save = () =>
  run("save", async (current) => {
    const added = props.device ? undefined : JSON.stringify(draft);
    const input = { ...form.value, modelId: form.value.modelId || null, target: target() };
    const saved = await store.save(input, props.device?.id);
    if (!current()) {
      // Pencere cevaptan önce kapandıysa da kaydedilen form yarım sayılmaz. Yeniden açılıp
      // değiştirilen form ise yeni bir cihazdır, kalır.
      if (JSON.stringify(draft) !== added) return;
      if (visible.value && !props.device) return clear();
      draft = blank();
      return;
    }
    if (added) draft = blank();
    visible.value = false;
    emit("saved", saved);
  });
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    :draggable="false"
    :header="device ? 'Cihazı düzenle' : 'Cihaz ekle'"
    class="form-dialog"
    @after-hide="emit('closed')"
  >
    <form id="cihaz-formu" ref="formBox" class="form" novalidate @submit.prevent="save">
      <p v-if="restored" class="resumed">
        Yarım kalan bilgiler duruyor.
        <Button label="Temizle" text class="small" @click="clear" />
      </p>
      <FormField v-slot="field" label="Ad" :error="errors.name">
        <!-- Telefonda düzenlerken klavye kendiliğinden açılıp kutuları örtmesin -->
        <InputText
          v-bind="field"
          v-model="form.name"
          :autofocus="!suspect && (wide || !device)"
          placeholder="Kazan dairesi PLC"
        />
      </FormField>

      <div class="field">
        <span id="protokol" class="field-label">Protokol</span>
        <SelectButton
          v-model="protocol"
          :options="PROTOCOLS"
          option-label="label"
          option-value="value"
          :unselectable="false"
          aria-labelledby="protokol"
        />
      </div>

      <div>
        <div class="field-row">
          <FormField v-slot="field" label="IP adresi" v-bind="note('address')" class="grow">
            <InputText
              v-bind="field"
              v-model="form.target.address"
              class="mono"
              :autofocus="suspect === 'address'"
              placeholder="192.168.1.10"
              autocomplete="off"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
            />
          </FormField>
          <FormField v-if="protocol !== 'PING'" v-slot="field" label="Port" v-bind="note('port')">
            <NumberInput
              v-bind="field"
              v-model="form.target.port"
              :autofocus="suspect === 'port'"
            />
          </FormField>
          <FormField
            v-if="protocol === 'MODBUS_TCP'"
            v-slot="field"
            label="Slave ID"
            v-bind="note('unitId')"
          >
            <NumberInput
              v-bind="field"
              v-model="form.target.unitId"
              :autofocus="suspect === 'unitId'"
            />
          </FormField>
          <FormField
            v-if="isSnmp(protocol)"
            v-slot="field"
            label="Community"
            :hint="communityNote.hint"
            v-bind="note('community')"
          >
            <InputText
              v-bind="field"
              v-model="form.target.community"
              class="mono"
              :placeholder="communityNote.placeholder"
              :autofocus="suspect === 'community'"
              autocomplete="off"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
            />
          </FormField>
        </div>
        <!-- Sonuç, düzeltilecek kutunun hemen altındadır -->
        <div ref="outcome" class="outcome" aria-live="polite">
          <ResultCard v-if="tried" :target="tried.target" :result="tried.result" :worked="worked" />
        </div>
      </div>

      <FormField
        v-if="modelKind(protocol)"
        v-slot="field"
        label="Model"
        :error="errors.modelId"
        :hint="modelHint"
      >
        <Choice
          v-if="canChoose"
          v-model="modelId"
          :options="modelChoices"
          :labelledby="field['aria-labelledby']"
          :describedby="field['aria-describedby']"
          :invalid="Boolean(errors.modelId)"
        />
      </FormField>

      <details
        class="more"
        :open="more"
        @toggle="more = ($event.target as HTMLDetailsElement).open"
      >
        <summary>
          <i class="pi pi-chevron-down" aria-hidden="true" />
          <span>
            Diğer ayarlar
            <span class="soft">{{ rhythm }}</span>
          </span>
        </summary>
        <div class="field-row">
          <FormField v-slot="field" label="Kontrol aralığı (sn)" :error="errors.intervalSeconds">
            <NumberInput v-bind="field" v-model="form.intervalSeconds" />
          </FormField>
          <FormField v-slot="field" label="Bekleme süresi (ms)" :error="errors.timeoutMs">
            <NumberInput v-bind="field" v-model="form.target.timeoutMs" />
          </FormField>
          <FormField v-slot="field" label="Yavaş sınırı (ms)" :error="errors.latencyWarnMs">
            <NumberInput v-bind="field" v-model="form.latencyWarnMs" placeholder="Yok" />
          </FormField>
        </div>
        <label class="switch">
          <InputSwitch v-model="form.enabled" />
          Düzenli olarak izle
        </label>
      </details>
    </form>

    <template #footer>
      <p v-if="failure" class="field-error" role="alert">{{ failure }}</p>
      <!-- disabled="false": düğmeler çalışırken de klavye odağını kaybetmez -->
      <Button
        label="Bağlantıyı dene"
        icon="pi pi-bolt"
        outlined
        :loading="busy === 'try'"
        :disabled="false"
        @click="attempt"
      />
      <Button
        label="Kaydet"
        type="submit"
        form="cihaz-formu"
        :loading="busy === 'save'"
        :disabled="false"
      />
    </template>
  </Dialog>
</template>
