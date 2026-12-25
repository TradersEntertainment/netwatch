<script setup lang="ts">
import { computed, getCurrentInstance } from "vue";

/** Etiket, kutu ve altındaki yazıyı (hata, yoksa ipucu) birbirine bağlar. */
const props = defineProps<{ label: string; error?: string; hint?: string }>();

const id = `alan-${getCurrentInstance()!.uid}`;
const bindings = computed(() => ({
  id,
  "aria-labelledby": `${id}-etiket`,
  "aria-invalid": props.error ? true : undefined,
  "aria-describedby": props.error || props.hint ? `${id}-not` : undefined,
}));
</script>

<template>
  <div class="field">
    <label :id="`${id}-etiket`" class="field-label" :for="id">{{ label }}</label>
    <slot v-bind="bindings" />
    <small v-if="error" :id="`${id}-not`" class="field-error">{{ error }}</small>
    <small v-else-if="hint" :id="`${id}-not`" class="field-hint">{{ hint }}</small>
  </div>
</template>
