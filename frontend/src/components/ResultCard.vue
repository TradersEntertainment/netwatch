<script setup lang="ts">
import { computed } from "vue";
import type { ReadOutcome, Result, Target } from "../api";
import { explain } from "../diagnosis";
import { readingText } from "../models";
import { explainRead, valueDetail, valueHint, valueText } from "../reading";
import { clock, latency } from "../status";
import CheckList from "./CheckList.vue";
import ConnectionPath from "./ConnectionPath.vue";

/**
 * Bir denemenin sonucu: ne oldu, büyük ihtimalle neden, nelere bakmalı?
 * Okuma testinde read de verilir. null ise erişim tamam olmadığı için okumaya geçilmemiştir.
 * computed: çarpan ve ekleme uygulanmış sayı, yoksa null
 * worked: cihaz bu ayarla daha önce cevap verdi.
 */
const props = defineProps<{
  target: Target;
  result: Result;
  read?: ReadOutcome | null;
  computed?: string | null;
  worked?: boolean;
}>();

const failed = computed(() => Boolean(props.result.reason || props.read?.failure));
const diagnosis = computed(() =>
  props.read?.failure
    ? explainRead(props.target, props.read.failure)
    : explain(props.target, props.result, props.worked),
);
const text = computed(() =>
  props.read ? readingText({ read: props.read, computed: props.computed ?? null }) : "",
);
const detail = computed(() => props.read?.detail ?? props.result.detail);
</script>

<template>
  <div class="result">
    <ConnectionPath v-if="read === undefined" :target="target" :result="result" />
    <div v-if="read && !read.failure">
      <strong class="is-ok">Değer okundu</strong>
      <p class="value" :class="{ 'value-long': text.length > 12 }">{{ text }}</p>
      <p v-if="props.computed">Cihazdan gelen sayı {{ valueText(read) }}.</p>
      <p>Cevap süresi {{ latency(read.latencyMs) }}.</p>
      <p class="soft">{{ valueDetail(read) }}</p>
      <p v-if="valueHint(read)" class="soft">{{ valueHint(read) }}</p>
    </div>
    <div v-else>
      <strong :class="failed ? 'is-down' : 'is-ok'">{{ diagnosis.title }}</strong>
      <p v-if="failed">{{ diagnosis.cause }}</p>
      <p v-else>Cevap süresi {{ latency(result.latencyMs) }}.</p>
      <p v-if="read === null">Erişim tamam olmadığı için değer okunmadı.</p>
    </div>
    <CheckList :checks="diagnosis.checks" />
    <p v-if="detail" class="soft">{{ detail }}</p>
    <!-- Test sonucu yanındaki teşhisten eski kalabilir -->
    <p v-if="read !== undefined" class="soft">{{ clock(result.checkedAt) }} denendi.</p>
  </div>
</template>
