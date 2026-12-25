<script setup lang="ts">
defineProps<{ checks: string[] }>();
</script>

<template>
  <div v-if="checks.length">
    <p class="checks-title">Sırayla bunlara bak</p>
    <ol class="checks">
      <li v-for="check in checks" :key="check">
        <span>{{ check }}</span>
      </li>
    </ol>
  </div>
</template>
