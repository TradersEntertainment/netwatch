<script setup lang="ts">
import { STATUS_LABEL, type Status } from "../status";

defineProps<{ status: Status }>();
const ICON: Record<Status, string> = {
  ok: "pi-check",
  trying: "pi-exclamation-triangle",
  unread: "pi-exclamation-triangle",
  warn: "pi-clock",
  down: "pi-times",
  unknown: "pi-question",
  paused: "pi-pause",
};
</script>

<template>
  <span class="mark" :class="`is-${status}`">
    <i class="pi" :class="ICON[status]" aria-hidden="true" />{{ STATUS_LABEL[status] }}
  </span>
</template>
