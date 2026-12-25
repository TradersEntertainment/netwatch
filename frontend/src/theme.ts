import darkTheme from "primevue/resources/themes/lara-dark-blue/theme.css?url";
import lightTheme from "primevue/resources/themes/lara-light-blue/theme.css?url";
import { ref } from "vue";

const KEY = "netwatch-tema";

export const dark = ref(
  (localStorage.getItem(KEY) ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "koyu" : "acik")) === "koyu",
);

// PrimeVue'nun teması sayfanın en başında durur, bizim renklerimiz onun üstüne yazar.
const link = document.createElement("link");
link.rel = "stylesheet";
document.head.prepend(link);

function apply() {
  link.href = dark.value ? darkTheme : lightTheme;
  document.documentElement.dataset.theme = dark.value ? "koyu" : "acik";
}
apply();

export function toggleTheme() {
  dark.value = !dark.value;
  localStorage.setItem(KEY, dark.value ? "koyu" : "acik");
  apply();
}
