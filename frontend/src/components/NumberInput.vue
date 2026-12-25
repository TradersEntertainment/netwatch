<script setup lang="ts">
import InputText from "primevue/inputtext";
import { ref, watch } from "vue";

/** PrimeVue'nun sayı kutusu değeri ancak kutudan çıkınca bildiriyor, bu her tuşta bildirir. */
const value = defineModel<number | null>({ required: true });

/** Yazılan hali ayrı durur: 1000'in başındaki 1 silinince kalan 000 yazarken 0'a dönmesin. */
const text = ref("");
const MAX_DIGITS = 9;
const toNumber = (digits: string) => (digits ? Number(digits) : null);
watch(
  value,
  (next) => {
    if (next !== toNumber(text.value)) text.value = next?.toString() ?? "";
  },
  { immediate: true },
);

function typed(event: Event) {
  const box = event.target as HTMLInputElement;
  box.value = text.value = box.value.replace(/\D/g, "").slice(0, MAX_DIGITS);
  value.value = toNumber(text.value);
}
/** Harf ya da fazla rakam hiç girmesin ki imleç yerinden oynamasın. Yapıştırılanı typed ayıklar. */
function guard(event: Event) {
  const { inputType, data } = event as InputEvent;
  const box = event.target as HTMLInputElement;
  const full = box.value.length >= MAX_DIGITS && box.selectionStart === box.selectionEnd;
  if (inputType === "insertText" && (full || /\D/.test(data ?? ""))) event.preventDefault();
}
</script>

<template>
  <InputText
    :model-value="text"
    inputmode="numeric"
    autocomplete="off"
    @beforeinput="guard"
    @input="typed"
  />
</template>
