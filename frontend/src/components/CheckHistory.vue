<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { lastResults, type Device, type Result } from "../api";
import { explain } from "../diagnosis";
import { answeredText, clock, latency } from "../status";

/** Son kontroller, soldan sağa. Uzun çubuk cevap geldi, kısa çubuk gelmedi. */
const props = defineProps<{ device: Device }>();

const results = ref<Result[]>([]);
watch(
  () => props.device.last?.checkedAt,
  async () => {
    try {
      results.value = (await lastResults(props.device.id)).toReversed();
    } catch {
      // Üstteki "bağlantı koptu" uyarısı zaten söylüyor. Eski liste ekranda kalsın.
    }
  },
  { immediate: true },
);

const failed = computed(() => results.value.filter((result) => result.reason));
/** Şimdi çalışan cihazın son hatası. Çalışmayanınki zaten teşhiste yazar. */
const lastFailure = computed(() =>
  results.value.at(-1)?.reason ? undefined : failed.value.at(-1),
);
/** Cevap geldi ama yavaş sınırını aştı. Kural sunucununkiyle aynı. */
function isLate({ reason, latencyMs }: Result) {
  const limit = props.device.latencyWarnMs;
  return !reason && limit !== null && latencyMs !== null && latencyMs > limit;
}
const describe = (result: Result) =>
  `${clock(result.checkedAt)}: ` +
  (result.reason ? explain(props.device.target, result).title : latency(result.latencyMs));
</script>

<template>
  <section v-if="results.length" class="history">
    <p>
      {{
        answeredText(results.length - failed.length, results.length, results.filter(isLate).length)
      }}
    </p>
    <ul class="sr-only">
      <li v-for="result in failed" :key="result.checkedAt">{{ describe(result) }}</li>
    </ul>
    <div class="strip-box" aria-hidden="true">
      <div class="strip">
        <span
          v-for="result in results"
          :key="result.checkedAt"
          :title="describe(result)"
          :class="result.reason ? 'bar-down' : isLate(result) ? 'bar-slow' : 'bar-ok'"
        />
      </div>
      <p v-if="results.length > 1" class="strip-ends">
        <span>{{ clock(results[0].checkedAt) }}</span>
        <span>{{ clock(results.at(-1)!.checkedAt) }}</span>
      </p>
    </div>
    <p v-if="lastFailure" class="soft" aria-hidden="true">Son hata {{ describe(lastFailure) }}</p>
  </section>
</template>
