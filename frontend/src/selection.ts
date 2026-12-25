/** Açık olan cihaz adres çubuğunda durur: telefonun geri tuşu listeye döner, adres paylaşılabilir. */

import { ref } from "vue";

const fromAddress = () => Number(/^#cihaz-(\d+)$/.exec(location.hash)?.[1]) || null;

export const selectedId = ref(fromAddress());
export const deviceHash = (id: number) => `#cihaz-${id}`;

/**
 * Listeden mi gelindi? Öyleyse listeye dönmek tarayıcının geri tuşuyla aynı iştir.
 * Bunu her geçmiş kaydı kendinde taşır, yeni kaydın durumu boş gelir.
 */
const mark = (fromList: boolean, url?: string) => history.replaceState({ fromList }, "", url);
if (!history.state) mark(false);
window.addEventListener("hashchange", () => {
  if (!history.state) mark(selectedId.value === null);
  selectedId.value = fromAddress();
});

export function openDevice(id: number) {
  location.hash = deviceHash(id);
}

/** Zaten ekranda duran cihazı seçili yapar. Geçmişte listeden açılmış gibi görünür. */
export function keepOpen(id: number) {
  history.pushState({ fromList: true }, "", deviceHash(id));
  selectedId.value = id;
}

export function backToList() {
  if (history.state?.fromList) history.back();
  else closeDevice();
}

/** Silinen cihazın adresi geçmişte kalmasın diye yerine listenin adresi yazılır. */
export function closeDevice() {
  mark(false, location.pathname);
  selectedId.value = null;
}

/** Liste ve cihaz yan yana sığıyor mu? styles.css'teki sınırla aynı. */
const side = matchMedia("(min-width: 860px)");
export const wide = ref(side.matches);
side.addEventListener("change", () => (wide.value = side.matches));
