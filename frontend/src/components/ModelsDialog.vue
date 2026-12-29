<script lang="ts">
/** Kaydedilmeden kapanan formlar. Pencereyi açan ekran değişse de yazılan durur. */
const unsaved = new Map<string, ModelDraft>();
</script>

<script setup lang="ts">
import Button from "primevue/button";
import Dialog from "primevue/dialog";
import InputText from "primevue/inputtext";
import SelectButton from "primevue/selectbutton";
import { useConfirm } from "primevue/useconfirm";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { readError, type DeviceModel } from "../api";
import { focusFirstError } from "../focus";
import {
  blankPoint,
  draftErrors,
  KIND_LABEL,
  pointTitle,
  toDraft,
  toInput,
  type ModelDraft,
  type PointDraft,
} from "../models";
import { FORMATS, hasOrder, isBit, ORDERS, REGISTER_TYPES } from "../reading";
import { useDevices, useModels } from "../store";
import Choice from "./Choice.vue";
import FormField from "./FormField.vue";
import NumberInput from "./NumberInput.vue";

/**
 * Cihaz modelleri: liste ve düzenleme aynı pencerededir. edit verilirse doğrudan o model açılır.
 * start verilirse yeni model onunla dolu başlar, kaydedilince pencereyi açan kapatır.
 *
 * saved bir olay gibi dinlenir ama işlevdir: olay, ekrandan kalkmış pencereden duyulmaz.
 */
const props = defineProps<{
  edit?: number;
  start?: ModelDraft;
  onSaved?: (id: number) => void;
}>();
const visible = defineModel<boolean>("visible", { required: true });

const store = useModels();
const devices = useDevices();
const confirm = useConfirm();

const KINDS = Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }));
/** Backend'deki sınırla aynı */
const MAX_POINTS = 50;

/** Boşsa liste görünür. */
const draft = ref<ModelDraft>();
const errors = ref<Record<string, string>>({});
const failure = ref("");
const busy = ref(false);
const formBox = ref<HTMLElement>();
const listBox = ref<HTMLElement>();

const users = (id?: number) => devices.devices.filter((device) => device.modelId === id).length;
const summary = (model: DeviceModel) => {
  const count = users(model.id);
  return `${KIND_LABEL[model.kind]}, ${model.points.length} değer, ${count ? `${count} cihaz kullanıyor` : "kullanan cihaz yok"}`;
};
const title = computed(() => {
  if (!draft.value) return "Cihaz modelleri";
  return draft.value.id === undefined ? "Model ekle" : "Modeli düzenle";
});

const ordered = ({ registerType, format }: PointDraft) => hasOrder(registerType, format);

/** Kullanılan modelin protokolü değişemez: yazdıkları boşa gitmesin diye baştan kapalıdır. */
const inUse = computed(() => (draft.value?.id === undefined ? 0 : users(draft.value.id)));

/** Formun dokunulmamış hali. Bundan farklıysa yazılan vardır, "Baştan başla" buna döner. */
let clean: ModelDraft | undefined;
/** Satırların anahtarı her açılışta yenidir, yazılan sayılmaz. */
const written = (form?: ModelDraft) =>
  JSON.stringify(form, (name, value) => (name === "key" ? undefined : value));
const changed = () => written(draft.value) !== written(clean);
const copy = (form: ModelDraft): ModelDraft => JSON.parse(JSON.stringify(form));
/** Açık formun unsaved içindeki yeri */
let key = "";
const resumed = ref(false);
function keep() {
  if (!draft.value) return;
  if (changed()) unsaved.set(key, draft.value);
  else unsaved.delete(key);
}
function forget() {
  unsaved.delete(key);
  clean = draft.value;
}
onBeforeUnmount(() => visible.value && keep());

/** Geç kalan cevap, bu arada açılan forma karışmasın. */
let turn = 0;
function show(next?: ModelDraft) {
  turn++;
  busy.value = false;
  errors.value = {};
  failure.value = "";
  clean = next;
  key = props.start ? JSON.stringify(toInput(props.start)) : String(next?.id);
  draft.value = next && (unsaved.get(key) ?? copy(next));
  resumed.value = changed();
}

/** Arkada süren liste isteği */
let refreshing: Promise<void> | undefined;
watch(visible, async (opened) => {
  turn++;
  busy.value = false;
  asking.value = false; // geri düğmesi soruyu haber vermeden kapatır
  if (!opened) return keep();
  if (props.start) return open(props.start);
  const wanted = () => store.models.find(({ id }) => id === props.edit);
  const known = wanted();
  if (known) void open(toDraft(known));
  else show();
  const mine = turn;
  const asked = (refreshing = store.load());
  await asked;
  if (refreshing === asked) refreshing = undefined;
  const model = wanted();
  if (!model || mine !== turn || busy.value) return;
  const next = toDraft(model);
  if (!known) return open(next);
  // Form beklemeden açılmıştı. Yazılana dokunulmaz, kutular yerinde kalır ki odak kaybolmasın
  next.points.forEach((point, i) => (point.key = draft.value!.points[i]?.key ?? point.key));
  const touched = changed();
  clean = next;
  if (!touched) draft.value = copy(next);
});

/** Forma geçince odak yazılacak ilk kutuda, listeye dönünce listede olur. */
async function open(next?: ModelDraft) {
  show(next);
  await nextTick();
  const box =
    formBox.value?.querySelector<HTMLElement>("[autofocus]") ??
    listBox.value?.querySelector("button");
  (box ?? document.querySelector<HTMLElement>(".add-model"))?.focus();
}
function back() {
  forget();
  if (props.edit || props.start) visible.value = false;
  else void open();
}
function restart() {
  unsaved.delete(key);
  void open(clean);
}

async function addPoint() {
  const { points } = draft.value!;
  points.push(blankPoint(points.at(-1)));
  await nextTick();
  formBox.value?.querySelector<HTMLElement>(".point:last-of-type input")?.focus();
}
async function removePoint(i: number) {
  draft.value!.points.splice(i, 1);
  errors.value = {}; // satır numaraları kaydı
  await nextTick();
  const rows = formBox.value?.querySelectorAll<HTMLElement>(".point") ?? [];
  rows[Math.min(i, rows.length - 1)]?.querySelector("input")?.focus();
}

async function save() {
  if (busy.value || !draft.value) return;
  failure.value = "";
  errors.value = draftErrors(draft.value);
  if (Object.keys(errors.value).length) return focusFirstError(formBox.value);
  busy.value = true;
  const mine = turn;
  const sent = draft.value;
  const place = key;
  const older = refreshing;
  try {
    const { id } = await store.save(toInput(sent), sent.id);
    void older?.then(store.load); // geç gelen eski liste kaydedileni ezmesin
    if (unsaved.get(place) === sent) unsaved.delete(place); // kaydedilirken pencere kapandıysa
    if (mine === turn) forget();
    props.onSaved?.(id);
    if (mine === turn && !props.start) back();
  } catch (error) {
    if (mine !== turn) return;
    busy.value = false;
    const { message, fields } = readError(error);
    errors.value = fields;
    if (!Object.keys(fields).length) failure.value = message;
    void focusFirstError(formBox.value);
  }
}

/** Silme sorusu açıkken Escape yalnızca soruyu kapatır. */
const asking = ref(false);
function askRemove({ id, name }: DeviceModel) {
  failure.value = "";
  const count = users(id);
  if (count) {
    failure.value = `${name} silinemez, ${count} cihaz kullanıyor. Önce onların modelini değiştir.`;
    return;
  }
  asking.value = true;
  confirm.require({
    header: `${name} silinsin mi?`,
    message: "İçindeki değer tanımları da silinir. Geri alınamaz.",
    acceptLabel: "Sil",
    rejectLabel: "Vazgeç",
    acceptClass: "p-button-danger",
    rejectClass: "p-button-text p-button-secondary",
    defaultFocus: "reject",
    onHide: () => (asking.value = false),
    reject: () => (asking.value = false),
    accept: async () => {
      asking.value = false;
      const mine = turn;
      try {
        await store.remove(id);
        if (mine === turn) void open(); // basılan düğme satırıyla birlikte gitti
      } catch (error) {
        if (mine === turn) failure.value = readError(error).message;
      }
    },
  });
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    :draggable="false"
    :close-on-escape="!asking"
    :header="title"
    class="form-dialog models-dialog"
  >
    <form
      v-if="draft"
      id="model-formu"
      ref="formBox"
      class="form"
      novalidate
      @submit.prevent="save"
    >
      <p v-if="resumed" class="resumed" role="status">
        Yarım kalan bilgiler duruyor.
        <Button label="Baştan başla" text class="small" @click="restart" />
      </p>
      <FormField v-slot="field" label="Modelin adı" :error="errors.name">
        <InputText
          v-bind="field"
          v-model="draft.name"
          :autofocus="!start"
          placeholder="Enerji analizörü"
        />
      </FormField>
      <div class="field">
        <span id="model-turu" class="field-label">Protokol</span>
        <SelectButton
          v-model="draft.kind"
          :options="KINDS"
          option-label="label"
          option-value="value"
          :option-disabled="() => inUse > 0 || Boolean(start)"
          :unselectable="false"
          aria-labelledby="model-turu"
        />
        <small v-if="inUse" class="field-hint">
          Bu modeli {{ inUse }} cihaz kullanıyor{{
            inUse > 1 ? ". Değişiklik hepsinde geçerli olur" : ""
          }}, protokol değiştirilemez.
        </small>
        <small v-else-if="start" class="field-hint">Cihazın protokolüyle aynıdır.</small>
        <small v-if="errors.kind" class="field-error" role="alert">{{ errors.kind }}</small>
      </div>

      <fieldset v-for="(point, i) in draft.points" :key="point.key" class="point">
        <legend>{{ pointTitle(i, point.name) }}</legend>
        <div class="field-row">
          <FormField v-slot="field" label="Ad" :error="errors[`points[${i}].name`]" class="grow">
            <InputText
              v-bind="field"
              v-model="point.name"
              :autofocus="Boolean(start) && i === 0"
              placeholder="Sıcaklık"
            />
          </FormField>
          <FormField v-slot="field" label="Birim" :error="errors[`points[${i}].unit`]">
            <InputText v-bind="field" v-model="point.unit" placeholder="°C" />
          </FormField>
          <FormField v-slot="field" label="Çarpan" :error="errors[`points[${i}].scale`]">
            <InputText
              v-bind="field"
              v-model="point.scale"
              inputmode="decimal"
              autocomplete="off"
              placeholder="1"
            />
          </FormField>
          <!-- inputmode yok: iPhone'un sayı klavyesinde eksi işareti bulunmaz -->
          <FormField v-slot="field" label="Ekle" :error="errors[`points[${i}].offset`]">
            <InputText v-bind="field" v-model="point.offset" autocomplete="off" placeholder="0" />
          </FormField>
        </div>
        <div v-if="draft.kind === 'MODBUS'" class="field-row places">
          <FormField v-slot="field" label="Register tipi">
            <Choice
              v-model="point.registerType"
              :options="REGISTER_TYPES"
              :labelledby="field['aria-labelledby']"
            />
          </FormField>
          <FormField v-slot="field" label="Adres" :error="errors[`points[${i}].registerAddress`]">
            <NumberInput v-bind="field" v-model="point.registerAddress" />
          </FormField>
          <FormField v-if="!isBit(point.registerType)" v-slot="field" label="Veri tipi">
            <Choice
              v-model="point.format"
              :options="FORMATS"
              :labelledby="field['aria-labelledby']"
            />
          </FormField>
          <!-- İlk satır bit okursa da tablonun son başlığı görünür -->
          <div v-else class="field bit">
            <span class="field-label">Veri tipi</span>
            <span class="soft">0 ya da 1</span>
          </div>
          <FormField v-if="ordered(point)" v-slot="field" label="Register sırası" class="order">
            <Choice
              v-model="point.order"
              :options="ORDERS"
              :labelledby="field['aria-labelledby']"
            />
          </FormField>
          <div v-else-if="i === 0 && draft.points.some(ordered)" class="field bit order">
            <span class="field-label">Register sırası</span>
          </div>
        </div>
        <FormField v-else v-slot="field" label="OID" :error="errors[`points[${i}].oid`]">
          <InputText
            v-bind="field"
            v-model="point.oid"
            class="mono"
            autocomplete="off"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            placeholder="1.3.6.1.2.1.1.5.0"
          />
        </FormField>
        <Button
          v-if="draft.points.length > 1"
          class="point-remove"
          icon="pi pi-trash"
          text
          severity="secondary"
          :title="`${i + 1}. değeri çıkar`"
          :aria-label="`${i + 1}. değeri çıkar`"
          @click="removePoint(i)"
        />
      </fieldset>

      <small v-if="errors.points" class="field-error" role="alert">{{ errors.points }}</small>
      <Button
        v-if="draft.points.length < MAX_POINTS"
        class="add-point"
        label="Değer ekle"
        icon="pi pi-plus"
        outlined
        severity="secondary"
        @click="addPoint"
      />
      <p class="field-hint">
        Cihazdan gelen sayı önce çarpılır, sonra eklenir: 722 gelir, çarpan 0,1 ve ekle -50 ise 22,2
        yazar.
        <template v-if="draft.kind === 'MODBUS'">
          Adres 0'dan başlar: belgedeki 40001, Holding register 0'dır.
          <template v-if="draft.points.some(ordered)">
            32 bitlik sayı saçma çıkarsa register sırasını CDAB yap.
          </template>
        </template>
      </p>
    </form>

    <div v-else ref="listBox" class="form">
      <p>
        Model, bir cihazda hangi değerlerin nereden okunacağını söyler. Bir kez yazılır, aynı
        modeldeki bütün cihazlar kullanır.
      </p>
      <ul v-if="store.models.length" class="models">
        <li v-for="model in store.models" :key="model.id">
          <span>
            <strong>{{ model.name }}</strong>
            <span class="soft">{{ summary(model) }}</span>
          </span>
          <Button
            title="Düzenle"
            icon="pi pi-pencil"
            outlined
            severity="secondary"
            :aria-label="`${model.name} modelini düzenle`"
            @click="open(toDraft(model))"
          />
          <Button
            title="Sil"
            icon="pi pi-trash"
            outlined
            severity="danger"
            :aria-label="`${model.name} modelini sil`"
            @click="askRemove(model)"
          />
        </li>
      </ul>
      <p v-else-if="store.loaded" class="soft">Henüz model yok.</p>
    </div>

    <template #footer>
      <p v-if="failure" class="field-error" role="alert">{{ failure }}</p>
      <template v-if="draft">
        <Button label="Vazgeç" text severity="secondary" @click="back" />
        <!-- disabled="false": düğme çalışırken de klavye odağını kaybetmez -->
        <Button label="Kaydet" type="submit" form="model-formu" :loading="busy" :disabled="false" />
      </template>
      <Button
        v-else
        class="add-model"
        label="Model ekle"
        icon="pi pi-plus"
        @click="open(toDraft())"
      />
    </template>
  </Dialog>
</template>
