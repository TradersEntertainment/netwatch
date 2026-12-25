import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/600.css";
import { createPinia } from "pinia";
import "primeicons/primeicons.css";
import PrimeVue, { usePrimeVue } from "primevue/config";
import ConfirmationService from "primevue/confirmationservice";
import ToastService from "primevue/toastservice";
import { createApp } from "vue";
import App from "./App.vue";
import "./theme.ts"; // renkleri ekran çizilmeden önce ayarlar
import "./styles.css";

const app = createApp(App);
app.use(createPinia()).use(PrimeVue).use(ConfirmationService).use(ToastService);

// Ekran okuyucuların okuduğu hazır sözler
app.runWithContext(() => {
  const locale = usePrimeVue().config.locale!;
  locale.aria!.close = "Kapat";
  locale.aria!.listLabel = "Seçenekler";
  locale.selectionMessage = "{0} seçenek seçili";
});

app.mount("#app");
