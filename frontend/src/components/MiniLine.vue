<script setup lang="ts">
import { computed } from "vue";
import type { Step } from "../diagnosis";

/** Hattın listedeki küçük hâli: takılan adım çarpı, sonrası ince çizgi. */
const props = defineProps<{ steps: Step[] }>();

const WIDTH = 66;
const END = 59; // cihazı gösteren kutunun solu
const HALF_GAP = 8;

const knots = computed(() =>
  props.steps.map(({ status }, i) => ({ status, x: (END / props.steps.length) * (i + 0.5) })),
);
const cut = computed(() => knots.value.find(({ status }) => status === "fail"));
const dead = computed(() => knots.value.every(({ status }) => status === "waiting"));
</script>

<template>
  <svg class="mini" :viewBox="`0 0 ${WIDTH} 14`" aria-hidden="true">
    <path v-if="!dead" class="mini-live" :d="`M0 7H${cut ? cut.x - HALF_GAP : END}`" />
    <path
      v-if="dead || cut"
      class="mini-cold"
      :d="`M${cut ? Math.min(cut.x + HALF_GAP, END) : 0} 7H${END}`"
    />
    <rect
      :class="dead || cut ? 'mini-off' : 'mini-ok'"
      :x="END"
      y="2"
      :width="WIDTH - END"
      height="10"
      rx="1"
    />
    <template v-for="{ status, x } in knots" :key="x">
      <path v-if="status === 'fail'" class="mini-cut" :d="`M${x - 4} 3l8 8m0-8l-8 8`" />
      <circle v-else :class="status === 'ok' ? 'mini-ok' : 'mini-wait'" :cx="x" cy="7" r="3.5" />
    </template>
  </svg>
</template>
