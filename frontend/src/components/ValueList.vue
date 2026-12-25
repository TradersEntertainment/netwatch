<script setup lang="ts">
import Button from "primevue/button";
import { computed } from "vue";
import type { Device } from "../api";
import { pointText } from "../models";
import { explainRead } from "../reading";
import { moment } from "../status";
import { useDevices } from "../store";

/** Cihazın modelindeki değerler. Her kontrolde okunur, okunamayanın sebebi teşhiste yazar. */
const props = defineProps<{ device: Device }>();
const emit = defineEmits<{ model: [id: number] }>();
const store = useDevices();

const values = computed(() =>
  props.device.values?.map((value) => ({
    ...value,
    text: pointText(value),
    problem: value.failure && explainRead(props.device.target, value.failure),
  })),
);
/** Son kontrolde okunmadıysa ya da sunucu gittiyse değerler eskidir, o günkü hatanın öğütleri de bugünü anlatmaz. */
const old = computed(() => store.lost || !props.device.last || Boolean(props.device.last.reason));
/**
 * Birimler kendi sütununda durur, rakamlar alt alta gelir. Sütun en uzun birim kadardır, ama tek
 * uzun birim bütün satırları daraltmasın: beş harften uzunu yalnızca kendi satırında yer kaplar.
 */
const unitLength = computed(() =>
  Math.min(5, Math.max(0, ...(values.value ?? []).map(({ unit }) => unit?.length ?? 0))),
);

const note = computed(() => {
  const { enabled, last, valuesReadAt } = props.device;
  const read = valuesReadAt && `Son okuma ${moment(valuesReadAt)}.`;
  if (store.lost && read) return read;
  if (!enabled) return read ? `${read} Cihaz izlenmiyor.` : "Cihaz izlenmiyor, değerler okunmuyor.";
  if (!last) return read ? `${read} Yeni kontrol sırada.` : "İlk okuma sırada.";
  if (last.reason)
    return read
      ? `${read} Son kontrol başarısız, değerler eski olabilir.`
      : "Değerler, kontrol başarılı olunca okunur.";
  return read ? "Her kontrolde yeniden okunur." : "İlk okuma sırada.";
});
</script>

<template>
  <section class="values" aria-label="Değerler">
    <header>
      <h3>Değerler</h3>
      <Button label="Modeli düzenle" text class="small" @click="emit('model', device.modelId!)" />
    </header>
    <dl v-if="values" :class="{ 'values-old': old }" :style="{ '--unit': unitLength }">
      <div v-for="(value, i) in values" :key="i">
        <dt>{{ value.name }}</dt>
        <dd v-if="value.problem && old" class="soft">Okunamadı</dd>
        <dd v-else-if="value.problem" class="is-unread">{{ value.problem.title }}</dd>
        <dd v-else :class="{ 'values-long': value.text.length > 12 }">
          <!-- Birimsiz sayı da öbür sayılarla hizalı kalır, birimsiz yazı sağ kenara dayanır -->
          <span class="reading">{{ value.text }}</span>
          {{ " " }}
          <span v-if="value.numeric ? unitLength : value.unit" class="unit">{{ value.unit }}</span>
        </dd>
      </div>
    </dl>
    <p class="soft">{{ note }}</p>
  </section>
</template>
