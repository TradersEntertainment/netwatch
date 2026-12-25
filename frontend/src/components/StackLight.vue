<script setup lang="ts">
import type { Status } from "../status";

/** Makinelerdeki ışık kulesi. Renk seçilemese de yanan katın yeri durumu söyler. */
defineProps<{ status: Status }>();
const LAMPS: { color: Status; on: Status[]; y: number }[] = [
  { color: "down", on: ["down"], y: 4 },
  { color: "warn", on: ["warn", "unread", "trying"], y: 16 },
  { color: "ok", on: ["ok"], y: 28 },
];
</script>

<template>
  <svg class="stack" viewBox="0 0 20 50" aria-hidden="true">
    <path class="stack-pole" d="M8 40h4v7H8z" />
    <path class="stack-body" d="M3 47h14v3H3zM4 0h12l1 3H3z" />
    <rect
      v-for="{ color, on, y } in LAMPS"
      :key="color"
      :class="[`lamp-${color}`, { 'lamp-on': on.includes(status) }]"
      x="3"
      :y="y"
      width="14"
      height="11"
      rx="1"
    />
  </svg>
</template>
