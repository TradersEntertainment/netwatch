import type { ToastMessageOptions } from "primevue/toast";
import { useToast } from "primevue/usetoast";
import { onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { readError, type Device, type DeviceInput } from "./api";
import type { Setting } from "./search";
import { useDevices } from "./store";

/** Son başarı bildirimi. Sayfanın hangi yanından gelirse gelsin yeni deneme onu kaldırır. */
let notice: ToastMessageOptions = {};

/**
 * Cihaz sayfasındaki bir düğmeyle ayar değiştirmek. Hata düğmenin yanında durur: bildirim olsaydı
 * yeniden basılacak düğmenin üstünü örterdi. Yeni deneme ya da ayarın değişmesi hatayı kaldırır.
 */
export function useChange(device: () => Device) {
  const store = useDevices();
  const toast = useToast();

  const problem = ref<{ message: string; advice?: string }>();
  /** Kaydedilmekte olan öneri */
  const applying = shallowRef<Setting>();
  let left = false;
  onBeforeUnmount(() => (left = true));

  function show(error: unknown, advice?: string) {
    const { message } = readError(error);
    if (!left) return void (problem.value = { message, advice });
    // Artık başka bir sayfada görünür: kimin hatası olduğu yazar, kendiliğinden kalkar
    const summary = `${device().name}: ${message}`;
    toast.add({ severity: "error", summary, detail: advice, life: 10_000 });
  }
  function clear() {
    problem.value = undefined;
    toast.remove(notice);
  }
  watch(
    () => JSON.stringify([device().target, device().modelId]),
    () => (problem.value = undefined),
  );

  /** Cihazın yalnızca verilen yanı değişir. */
  async function change(part: Partial<DeviceInput>) {
    clear();
    const { id, name, target, modelId, intervalSeconds, latencyWarnMs, enabled } = device();
    const same = { name, target, modelId, intervalSeconds, latencyWarnMs, enabled };
    await store.save({ ...same, ...part }, id);
  }

  async function apply(setting: Setting) {
    if (applying.value) return;
    const { port, unitId } = setting;
    const { target } = device();
    applying.value = setting;
    try {
      await change({ target: { ...target, port, unitId } });
      notice = {
        severity: "success",
        summary: `Ayar değişti: port ${port}, Slave ID ${unitId}`,
        detail: `Önceki: port ${target.port}, Slave ID ${target.unitId}`,
        life: 10_000,
      };
      toast.add(notice);
    } catch (error) {
      show(error);
    } finally {
      applying.value = undefined;
    }
  }

  return { problem, show, clear, change, applying, apply };
}
