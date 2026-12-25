import { nextTick } from "vue";

/** Hatalı ilk kutuya gider: sebebiyle birlikte ekranda görünür, ekran okuyucu da hatayı okur. */
export async function focusFirstError(form?: HTMLElement) {
  await nextTick();
  const box = form?.querySelector<HTMLElement>("[aria-invalid=true]");
  box?.focus();
  box?.closest(".field")?.scrollIntoView({ block: "nearest" });
}
