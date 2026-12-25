<script setup lang="ts" generic="T extends string | number">
import Dropdown from "primevue/dropdown";
import { computed } from "vue";

/** Açılan seçim kutusu */
const props = defineProps<{
  options: { value: T; label: string }[];
  labelledby: string;
  invalid?: boolean;
  /** Altındaki hatanın ya da ipucunun id'si */
  describedby?: string;
}>();
const value = defineModel<T>({ required: true });

const box = computed(() => ({
  "aria-invalid": props.invalid || undefined,
  "aria-describedby": props.describedby,
}));

/**
 * Escape açık listeyi kapatır, liste kapalıysa kutunun durduğu pencereyi kapatmalıdır. Kütüphanenin
 * kutusu tuşu iki durumda da kendine saklar, kapalıyken tuş kutunun dışından yeniden yollanır.
 */
function escape(event: KeyboardEvent) {
  const box = event.currentTarget as HTMLElement;
  if (box.querySelector('[aria-expanded="true"]')) return;
  event.stopPropagation();
  box.parentElement!.dispatchEvent(new KeyboardEvent(event.type, event));
}
</script>

<template>
  <div class="choice" @keydown.esc.capture="escape">
    <Dropdown
      v-model="value"
      scroll-height="260px"
      :options
      option-label="label"
      option-value="value"
      :aria-labelledby="labelledby"
      :input-props="box"
      :class="{ 'choice-invalid': invalid }"
    />
  </div>
</template>
