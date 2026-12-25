<script setup lang="ts">
import Button from "primevue/button";
import { useToast } from "primevue/usetoast";
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { readError, tryTarget, type Device } from "../api";
import { useChange } from "../change";
import {
  canSearch,
  changeLabel,
  conclusion,
  late,
  maybeGateway,
  nextSetting,
  patience,
  pauseBefore,
  savedWorks,
  searchMinutes,
  suggestions,
  tried,
  usedBy,
  WHOSE,
  type Attempt,
  type Setting,
} from "../search";
import { hasAnswered } from "../status";
import { useDevices } from "../store";

/**
 * Doğru ayarı bulma. Düğmeye basılınca yalnızca bu cihazda, tek tek dener. Bulduğunu önerir, ayar
 * ancak önerinin düğmesine basılınca değişir.
 */
const props = defineProps<{
  device: Device;
  /** Ayar çalışıyordu, sorun başka cihazlarla ortak. Arama önerilmez ama süren arama kesilmez. */
  quiet?: boolean;
}>();
const emit = defineEmits<{ ask: []; closed: [] }>();

const store = useDevices();
const toast = useToast();

const saved = computed<Setting>(() => ({
  port: props.device.target.port!,
  unitId: props.device.target.unitId!,
}));
const state = ref<"idle" | "running" | "stopped" | "done">("idle");
const attempts = ref<Attempt[]>([]);
/** Şu an sorulan */
const asking = ref<Setting>();
const failure = ref("");
const { problem, clear, applying, apply } = useChange(() => props.device);

const minutes = computed(() => searchMinutes(props.device.target.timeoutMs!));
const found = computed(() =>
  suggestions(saved.value, attempts.value).map((setting) => ({
    setting,
    label: changeLabel(saved.value, setting),
    note: note(setting),
  })),
);
function note(attempt: Attempt): string {
  const { unitId, result } = attempt;
  const owner = usedBy(store.devices, props.device, attempt);
  if (owner) return `Bu ayarı ${owner.name} kullanıyor.`;
  if (result.reason) return "Cevap verdi ama kendi arızasını bildiriyor.";
  if (late(attempt, props.device.target.timeoutMs!))
    return "Cevap geç geldi. Sonra bekleme süresini de artır.";
  if (maybeGateway(unitId)) return "Arada ağ geçidi varsa cevap onun kendisinden gelmiş olabilir.";
  return "Cevap geldi.";
}
const status = computed(() => {
  if (state.value === "done" && !failure.value)
    return conclusion(
      saved.value,
      attempts.value,
      props.device.target.timeoutMs!,
      hasAnswered(props.device),
    );
  return [
    failure.value && `Arama yarıda kaldı. ${failure.value}.`,
    state.value === "stopped" && "Arama durduruldu.",
    found.value.length && WHOSE,
  ]
    .filter(Boolean)
    .join(" ");
});

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Süren arama kendi sırasını bilir. Sıra değişince geç gelen cevap önemsizdir. */
let turn = 0;
/** Cihaza giden son soru ve ardındaki ara. Durdurulan aramanın sorusu bitmeden yenisi gitmez. */
let asked: Promise<unknown> = Promise.resolve();
onBeforeUnmount(() => turn++);

async function search() {
  const mine = ++turn;
  clear();
  attempts.value = [];
  failure.value = "";
  state.value = "running";
  asking.value = undefined;
  await asked;
  try {
    for (let next; mine === turn && (next = nextSetting(saved.value, attempts.value));) {
      const { port, unitId } = next;
      if (attempts.value.length) await wait(pauseBefore(next, attempts.value));
      if (mine !== turn) return;
      asking.value = { port, unitId };
      emit("ask");
      const { target } = props.device;
      const timeoutMs = patience(target.timeoutMs!);
      const answer = tryTarget({ ...target, port, unitId, timeoutMs });
      asked = answer.then(
        () => wait(500),
        () => undefined,
      );
      const result = await answer;
      if (mine === turn) attempts.value.push({ port, unitId, result });
    }
  } catch (error) {
    if (mine === turn) failure.value = readError(error).message;
  }
  if (mine !== turn) return;
  state.value = "done";
  if (failure.value || !savedWorks(saved.value, attempts.value)) return;
  // Sayfadaki teşhis de tazelensin. Cihaz düzelince bu bölüm kapanır, sonuç yine de okunabilsin.
  toast.add({ severity: "info", summary: status.value, life: 8000 });
  await store.check(props.device.id).catch(() => undefined);
}
function stop() {
  turn++;
  state.value = "stopped";
}

/** Cihaz düzeldiyse ya da ayarı değiştiyse arama da bulunanlar da eskimiştir. */
watch(
  () => {
    const { target, enabled, last } = props.device;
    return JSON.stringify([target, enabled, last?.reason === null]);
  },
  () => {
    turn++;
    state.value = "idle";
    attempts.value = [];
    failure.value = "";
    problem.value = undefined;
  },
);

const root = ref<HTMLElement>();
watch(problem, async (now) => {
  if (!now) return;
  await nextTick();
  root.value?.querySelector(".field-error")?.scrollIntoView({ block: "nearest" });
});
const shown = computed(
  () =>
    state.value !== "idle" || (!props.quiet && canSearch(props.device.target, props.device.last)),
);
/** Bölüm, içindeki düğme odaktayken kapanırsa odak sayfada kaybolmasın. */
watch(shown, async () => {
  if (!root.value?.contains(document.activeElement)) return;
  await nextTick();
  emit("closed");
});

async function choose(setting: Setting) {
  if (state.value === "running") stop();
  await apply(setting);
}
</script>

<template>
  <section v-if="shown" ref="root" class="finder" aria-label="Doğru ayarı bulma">
    <!-- Tek düğme: arama başlayınca ve bitince klavye odağı üstünde kalır -->
    <Button
      :label="state === 'running' ? 'Durdur' : state === 'idle' ? 'Doğru ayarı ara' : 'Yeniden ara'"
      :icon="state === 'running' ? 'pi pi-stop-circle' : 'pi pi-search'"
      outlined
      @click="state === 'running' ? stop() : search()"
    />
    <p v-if="state === 'idle'" class="soft">
      Yaygın portları ve Slave ID'leri yalnızca bu cihazda, yavaşça dener. Genelde
      {{ minutes }} dakikadan kısa sürer. Cihaza bir şey yazmaz, ayarı sen onaylamadan değiştirmez.
    </p>
    <p v-if="state === 'running' && asking">
      <i class="pi pi-spin pi-spinner" aria-hidden="true" />
      Port {{ asking.port }}, Slave ID {{ asking.unitId }} deneniyor
    </p>
    <p role="status">{{ status }}</p>
    <!-- disabled="false": düğme çalışırken de klavye odağını kaybetmez -->
    <ul v-if="found.length" class="found">
      <li v-for="{ setting, label, note: text } in found" :key="label">
        <Button
          :label
          class="small"
          outlined
          :loading="applying === setting"
          :disabled="false"
          @click="choose(setting)"
        />
        <span>{{ text }}</span>
      </li>
    </ul>
    <p v-if="problem" class="field-error" role="alert">{{ problem.message }}</p>
    <ul v-if="attempts.length" class="soft">
      <li v-for="line in tried(attempts)" :key="line">{{ line }}</li>
    </ul>
  </section>
</template>
