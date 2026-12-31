<script setup lang="ts">
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  readError,
  readValue,
  type Device,
  type Reading,
  type ReadInput,
  type RegisterOrder,
  type RegisterType,
  type Target,
  type ValueFormat,
} from "../api";
import { useChange } from "../change";
import { focusFirstError } from "../focus";
import { draftFrom, numberError, parseNumber, type ModelDraft } from "../models";
import { FORMATS, hasOrder, isBit, ORDERS, REGISTER_TYPES } from "../reading";
import { canSearch, changeLabel, usedBy, WHOSE, type Setting } from "../search";
import { selectedId } from "../selection";
import { hasAnswered } from "../status";
import { useDevices } from "../store";
import Choice from "./Choice.vue";
import FormField from "./FormField.vue";
import ModelsDialog from "./ModelsDialog.vue";
import NumberInput from "./NumberInput.vue";
import ResultCard from "./ResultCard.vue";

/**
 * Okuma testi: cihazdan tek bir değer okur, cihaza bir şey yazmaz. Sonuç işe yararsa kayda geçirmeyi
 * önerir: cevap veren Slave ID'yi ya da okunan değeri. Ayar ancak düğmesine basılınca değişir.
 */
const props = defineProps<{ device: Device }>();
const done = defineModel<{ target: Target; reading: Reading }>();

const store = useDevices();

const unitId = ref(props.device.target.unitId);
const registerType = ref<RegisterType>("HOLDING_REGISTER");
const registerAddress = ref<number | null>(0);
const format = ref<ValueFormat>("UINT16");
const order = ref<RegisterOrder>("ABCD");
const oid = ref("1.3.6.1.2.1.1.1.0"); // sysDescr: her SNMP cihazında bulunan tanım yazısı

const scale = ref("");
const offset = ref("");

const errors = ref<Record<string, string>>({});
const busy = ref(false);
const form = ref<HTMLElement>();
const outcome = ref<HTMLElement>();

const modbus = computed(() => props.device.target.protocol === "MODBUS_TCP");
const addressHint = computed(() => {
  const { firstInDocs } = REGISTER_TYPES.find(({ value }) => value === registerType.value)!;
  return `0'dan başlar. Belgede ${firstInDocs} yazıyorsa 0 yaz.`;
});

const input = computed<ReadInput>(() => {
  const { target } = props.device;
  const numbers = { scale: parseNumber(scale.value), offset: parseNumber(offset.value) };
  if (!modbus.value) return { target, ...numbers, snmp: { oid: oid.value } };
  return {
    ...numbers,
    target: { ...target, unitId: unitId.value },
    modbus: {
      registerType: registerType.value,
      registerAddress: registerAddress.value,
      format: format.value,
      order: hasOrder(registerType.value, format.value) ? order.value : null,
    },
  };
});

watch(
  () => props.device.target.unitId,
  (saved) => (unitId.value = saved),
);
/** Sonuç yalnızca sorulan yer içindir. Form ya da cihazın ayarı değişince ekrandan kalkar. */
watch(
  () => JSON.stringify([input.value, scale.value, offset.value]),
  () => {
    done.value = undefined;
    errors.value = {};
  },
);

const { problem, show, clear, change, applying, apply } = useChange(() => props.device);
let left = false;
onBeforeUnmount(() => (left = true));
watch(problem, async (now) => {
  if (!now) return;
  await nextTick();
  outcome.value?.lastElementChild?.scrollIntoView({ block: "nearest" });
});

async function read() {
  if (busy.value) return;
  clear();
  done.value = undefined;
  // Boş gönderilirse sunucu 1 sayar, ekranda ise boş görünür
  const wrong = {
    unitId: modbus.value && unitId.value === null ? "Slave ID yaz" : undefined,
    scale: numberError(scale.value),
    offset: numberError(offset.value),
  };
  errors.value = Object.fromEntries(Object.entries(wrong).filter(([, error]) => error)) as Record<
    string,
    string
  >;
  if (Object.keys(errors.value).length) return focusFirstError(form.value);
  busy.value = true;
  const asked = input.value;
  try {
    const reading = await readValue(asked, props.device.id);
    // Cevap beklerken form değiştiyse sonuç artık ekrandaki yere ait değil
    if (JSON.stringify(asked) !== JSON.stringify(input.value)) return;
    done.value = { target: asked.target, reading };
    await nextTick();
    outcome.value?.scrollIntoView({ block: "nearest" }); // sonuç ekranın altında kalabiliyor
  } catch (error) {
    if (left) return;
    errors.value = readError(error).fields;
    void focusFirstError(form.value);
    if (!Object.keys(errors.value).length) show(error);
  } finally {
    busy.value = false;
  }
}

const setting = ({ port, unitId }: Target): Setting => ({ port: port!, unitId: unitId! });
/**
 * Kayıtlı Slave ID susuyor, denenen cevap verdi. Çalışan cihazda önerilmez, ağ geçidinin arkasındaki
 * komşusu denenmiş olabilir.
 */
const offer = computed(() => {
  const { device } = props;
  if (!done.value || done.value.reading.access.reason) return undefined;
  if (!canSearch(device.target, device.last)) return undefined;
  const saved = setting(device.target);
  const tested = setting(done.value.target);
  if (tested.unitId === saved.unitId) return undefined;
  const owner = usedBy(store.devices, device, tested);
  return { saved, tested, owner, label: changeLabel(saved, tested) };
});

/** Modeli olmayan cihazda değer okundu. Başka Slave ID'de okunan bu cihazın değeri değildir. */
const fresh = computed(
  () => !props.device.modelId && done.value?.reading.read?.failure === null && done.value.target,
);
const keepable = computed(() => fresh.value && fresh.value.unitId === props.device.target.unitId);
const start = ref<ModelDraft>();
const modelOpen = ref(false);
function keepReading() {
  start.value = draftFrom(props.device.name, input.value);
  modelOpen.value = true;
}
async function selectModel(modelId: number) {
  try {
    await change({ modelId });
  } catch (error) {
    show(error, "Model kaydedildi. Kullanmak için Düzenle'ye bas, modeli seç.");
  }
  modelOpen.value = false;
}
watch(selectedId, () => (modelOpen.value = false)); // geri tuşu pencereyi de kapatır

/** Odaktaki düğme ekrandan kalktıysa odak sayfada kaybolmaz, cihaza geçer. Sonuç da görünür. */
function rescueFocus(result: string) {
  const pane = form.value?.closest("main");
  if (!pane || document.activeElement !== document.body) return;
  pane.querySelector(result)?.scrollIntoView({ block: "center" });
  pane.focus({ preventScroll: true });
}
watch([offer, keepable], async () => {
  if (!outcome.value?.contains(document.activeElement)) return;
  await nextTick();
  rescueFocus("h2");
});
</script>

<template>
  <section class="read-test" aria-label="Okuma testi">
    <h3>Okuma testi</h3>
    <p v-if="!device.modelId && device.last?.reason === null" class="soft">
      Cihazın modeli yok, değerleri kendiliğinden okunmaz. Bir değer oku, sonra kaydet.
    </p>
    <form ref="form" novalidate @submit.prevent="read">
      <template v-if="modbus">
        <FormField v-slot="field" label="Slave ID" :error="errors.unitId">
          <NumberInput v-bind="field" v-model="unitId" />
        </FormField>
        <FormField
          v-slot="field"
          label="Register adresi"
          :error="errors.registerAddress"
          :hint="addressHint"
        >
          <NumberInput v-bind="field" v-model="registerAddress" />
        </FormField>
        <FormField v-slot="field" label="Register tipi" :error="errors.registerType" class="full">
          <Choice
            v-model="registerType"
            :options="REGISTER_TYPES"
            :labelledby="field['aria-labelledby']"
          />
        </FormField>
        <FormField
          v-if="!isBit(registerType)"
          v-slot="field"
          label="Veri tipi"
          :error="errors.format"
          class="full"
        >
          <Choice v-model="format" :options="FORMATS" :labelledby="field['aria-labelledby']" />
        </FormField>
        <FormField
          v-if="hasOrder(registerType, format)"
          v-slot="field"
          label="Register sırası"
          :error="errors.order"
          class="full"
        >
          <Choice v-model="order" :options="ORDERS" :labelledby="field['aria-labelledby']" />
        </FormField>
      </template>
      <FormField
        v-else
        v-slot="field"
        label="OID"
        :error="errors.oid"
        hint="Hazır yazan OID cihazın tanımıdır (sysDescr)."
        class="full"
      >
        <InputText
          v-bind="field"
          v-model="oid"
          class="mono"
          autocomplete="off"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
        />
      </FormField>
      <div class="numbers full">
        <FormField v-slot="field" label="Çarpan" :error="errors.scale">
          <InputText
            v-bind="field"
            v-model="scale"
            inputmode="decimal"
            autocomplete="off"
            placeholder="1"
          />
        </FormField>
        <!-- inputmode yok: iPhone'un sayı klavyesinde eksi işareti bulunmaz -->
        <FormField v-slot="field" label="Ekle" :error="errors.offset">
          <InputText v-bind="field" v-model="offset" autocomplete="off" placeholder="0" />
        </FormField>
      </div>
      <!-- disabled="false": düğme çalışırken de klavye odağını kaybetmez -->
      <Button
        :label="busy ? 'Okunuyor' : 'Değeri oku'"
        type="submit"
        outlined
        class="full"
        :loading="busy"
        :disabled="false"
      />
    </form>
    <div ref="outcome" class="outcome" aria-live="polite">
      <p v-if="busy" class="sr-only">Okunuyor</p>
      <ResultCard
        v-if="done"
        :target="done.target"
        :result="done.reading.access"
        :read="done.reading.read"
        :computed="done.reading.computed"
        :worked="hasAnswered(device) && done.target.unitId === device.target.unitId"
      />
      <div v-if="offer" class="offer">
        <strong>
          Cihaz Slave ID {{ offer.tested.unitId }} ile cevap verdi. Kayıtlı olan
          {{ offer.saved.unitId }}.
        </strong>
        <p v-if="offer.owner">Bu ayarı {{ offer.owner.name }} kullanıyor.</p>
        <p class="soft">{{ WHOSE }}</p>
        <Button
          :label="offer.label"
          :loading="Boolean(applying)"
          :disabled="false"
          @click="apply(offer.tested)"
        />
      </div>
      <div v-else-if="fresh" class="offer">
        <Button v-if="keepable" label="Bunu her kontrolde oku" outlined @click="keepReading" />
        <p v-else class="soft">
          Bu değer Slave ID {{ fresh.unitId }} ile okundu, kayıtlı olan {{ device.target.unitId }}.
          Bu cihazın modeline eklenmez.
        </p>
      </div>
      <p v-if="problem" class="field-error">
        {{ [problem.message, problem.advice].filter(Boolean).join(". ") }}
      </p>
    </div>
    <ModelsDialog
      v-model:visible="modelOpen"
      :start
      @saved="selectModel"
      @after-hide="rescueFocus('.values h3')"
    />
  </section>
</template>
