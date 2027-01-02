<script setup lang="ts">
import Button from "primevue/button";
import InputText from "primevue/inputtext";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { readError, setUp, signIn, type Entry } from "../api";
import { focusFirstError } from "../focus";
import { useDevices } from "../store";
import FormField from "./FormField.vue";

/** İlk açılışta kullanıcıyı oluşturur, sonrasında onunla giriş yaptırır. */
const props = defineProps<{ entry: Entry }>();

const store = useDevices();
const first = computed(() => props.entry === "setup");

const cover = ref<HTMLDialogElement>();
const name = ref("");
const password = ref("");
const again = ref("");
const busy = ref(false);
const errors = ref<Record<string, string>>({});
const failure = ref("");

/** Modal pencere altındaki her şeyi, açık formları da kapatır: ne görünür ne tıklanır. */
onMounted(() => cover.value!.showModal());
onBeforeUnmount(() => cover.value?.close()); // odak geldiği yere döner

async function submit() {
  if (busy.value) return;
  errors.value = {};
  failure.value = "";
  if (first.value && password.value !== again.value) {
    errors.value = { again: "İki şifre aynı değil" };
    return focusFirstError(cover.value);
  }
  busy.value = true;
  try {
    await (first.value ? setUp : signIn)(name.value, password.value);
    await store.refresh(); // liste gelince bu ekran kalkar
  } catch (error) {
    const { message, fields } = readError(error);
    errors.value = fields;
    if (!Object.keys(fields).length) failure.value = message;
    void focusFirstError(cover.value);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <!-- Esc ile kapanmaz. Tuşlar alttaki pencerelere de gitmez, yoksa Esc yarım kalan formu kapatırdı. -->
  <dialog
    ref="cover"
    class="entry"
    aria-labelledby="giris-basligi"
    @cancel.prevent
    @close="cover?.showModal()"
    @keydown.stop
    @keydown.esc.prevent
  >
    <form class="form" novalidate @submit.prevent="submit">
      <span class="brand">
        <img src="/favicon.svg" alt="" width="26" height="26" />
        NetWatch
      </span>
      <div>
        <h2 id="giris-basligi">{{ first ? "İlk kullanıcıyı oluştur" : "Giriş yap" }}</h2>
        <p v-if="first" class="soft">
          Bu ekran bir kez çıkar. Panel bundan sonra burada yazdığın ad ve şifreyle açılır.
        </p>
      </div>
      <FormField v-slot="field" label="Kullanıcı adı" :error="errors.name">
        <InputText
          v-bind="field"
          v-model="name"
          name="username"
          autofocus
          autocomplete="username"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
        />
      </FormField>
      <FormField
        v-slot="field"
        label="Şifre"
        :error="errors.password"
        :hint="first ? 'En az 10 karakter.' : undefined"
      >
        <InputText
          v-bind="field"
          v-model="password"
          name="password"
          type="password"
          :autocomplete="first ? 'new-password' : 'current-password'"
        />
      </FormField>
      <FormField v-if="first" v-slot="field" label="Şifre, bir daha" :error="errors.again">
        <InputText
          v-bind="field"
          v-model="again"
          name="password-again"
          type="password"
          autocomplete="new-password"
        />
      </FormField>
      <p v-if="failure" class="field-error" role="alert">{{ failure }}</p>
      <Button type="submit" :label="first ? 'Oluştur ve gir' : 'Giriş yap'" :loading="busy" />
    </form>
  </dialog>
</template>
