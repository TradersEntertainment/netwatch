<script setup lang="ts">
import { computed } from "vue";
import type { Result, Target } from "../api";
import pcPicture from "../assets/pc.webp";
import { steps, type StepStatus } from "../diagnosis";
import { PICTURE } from "../pictures";
import Cable from "./Cable.vue";

/** Küçük hat. Sırayla bakılan adımlar: Ağ, Port, Modbus. Nerede takıldığı bir bakışta görünür. */
const props = defineProps<{ target: Target; result: Result }>();

const path = computed(() => steps(props.target, props.result));
const SPOKEN: Record<StepStatus, string> = {
  ok: "tamam",
  fail: "takıldı",
  waiting: "bakılmadı",
};
</script>

<template>
  <div class="line line-small" :style="{ '--steps': path.length }">
    <Cable :steps="path" :readable="false" small />
    <div class="end">
      <img :src="pcPicture" alt="" width="64" height="64" />
    </div>
    <ol aria-label="Bağlantı adımları">
      <li
        v-for="(step, i) in path"
        :key="step.label"
        class="step"
        :class="`step-${step.status}`"
        :style="{ '--column': i + 2 }"
      >
        <span class="step-text">
          <span class="step-name">
            <i v-if="step.status === 'fail'" class="pi pi-times" aria-hidden="true" />
            {{ step.label }}
          </span>
        </span>
        <span class="knot" />
        <span class="sr-only">{{ SPOKEN[step.status] }}</span>
      </li>
    </ol>
    <div class="end end-device" :class="{ 'end-dark': result.reason }">
      <img :src="PICTURE[target.protocol]" alt="" width="64" height="64" />
    </div>
  </div>
</template>
