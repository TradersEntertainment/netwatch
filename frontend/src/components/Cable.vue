<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, ref, watch } from "vue";
import { cable, type Cable, type Knot } from "../cable";
import type { Step } from "../diagnosis";

/**
 * Bilgisayardan cihaza giden kablo. İçinde durduğu .line kutusundaki resimlerin, durakların ve
 * bölümlerin yerini ölçer, aralarına kabloyu çizer. Yer değişince yeniden ölçer.
 */
const props = defineProps<{
  steps: Step[];
  readable: boolean;
  /** Okunamayan değer var. Sebebi teşhiste yazar, çizgi iki sütuna birden iner. */
  unread?: boolean;
  /** Son durak "Değerler"i değil okuma testinin sonucunu gösteriyor. */
  tested?: boolean;
  /** Formdaki küçük hat için küçük konnektörler */
  small?: boolean;
}>();

/** Duraktan ilgili bölüme inen ince çizgi: neyin nereye ait olduğu görünür. */
interface Drop {
  path: string;
  kind: "fail" | "good" | "plain" | "warn";
}
interface Drawing extends Cable {
  knots: Knot[];
  drops: Drop[];
  down: boolean;
}

const svg = ref<SVGSVGElement>();
const signal = ref<SVGPathElement>();
const drawing = shallowRef<Drawing>();

function measure() {
  const line = svg.value?.parentElement;
  if (!line) return;
  const base = line.getBoundingClientRect();
  const box = (element: Element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - base.left, y: top - base.top, width, height };
  };
  const down = getComputedStyle(line).getPropertyValue("--axis").trim() === "down";
  const knots = [...line.querySelectorAll(".knot")].map((element, i): Knot => {
    const { x, y, width, height } = box(element);
    return { x: x + width / 2, y: y + height / 2, status: props.steps[i].status };
  });
  const [pc, device] = [...line.querySelectorAll(".end img")].map(box);
  const { x, y } = knots[0];
  const start = down ? { x, y: pc.y + pc.height * 0.8 } : { x: pc.x + pc.width * 0.86, y };
  const end = down
    ? { x, y: device.y + device.height * 0.55 }
    : { x: device.x + device.width / 2, y };

  drawing.value = { ...cable(start, knots, end, down), knots, down, drops: drops() };

  function drops(): Drop[] {
    const cut = props.steps.findIndex(({ status }) => status === "fail");
    const label = (i: number) => box(line!.querySelectorAll(".step-text")[i]);
    if (down)
      return cut < 0
        ? []
        : [{ path: `M${knots[cut].x - 13} ${knots[cut].y}H${label(cut).x + 2}`, kind: "fail" }];

    // Bölümün üst kenarının ortası. Tarayıcı ikisini de tam piksele çizer, çizgi kenara denk gelsin
    const top = (selector: string) => {
      const section = line!.querySelector(selector);
      return section && Math.round(section.getBoundingClientRect().top) + 1 - Math.round(base.top);
    };
    const read = top(".read");
    const access = props.steps.length - (props.readable ? 2 : 1); // erişimin son adımı
    const all: Drop[] = [];
    const drop = (i: number, to: number | null, kind: Drop["kind"], across = "") => {
      if (to === null) return;
      const { y: labelTop, height } = label(i);
      const from = kind === "fail" ? labelTop + height - 2 : knots[i].y + 14;
      all.push({ path: `M${knots[i].x} ${from}V${to}${across}`, kind });
    };
    if (props.unread) {
      const { x, width } = box(line!.querySelector(".diagnosis")!);
      if (!props.tested) drop(access + 1, read, cut < 0 ? "warn" : "fail", `H${x + width}`);
      return all;
    }
    // Testin hatası "Değerler"e ait değildir
    if (cut >= 0 && !(props.tested && cut > access))
      drop(cut, cut > access ? read : top(".diagnosis"), "fail");
    if (knots[access].status === "ok") drop(access, top(".diagnosis"), "good");
    if (cut !== access + 1) drop(access + 1, read, "plain");
    return all;
  }
}

/** Soru hattan geçer, kesikte durur. Cevap veren cihazdan geri döner. */
function sendSignal() {
  const path = signal.value;
  const length = path?.getTotalLength();
  if (!path || !length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  path.setAttribute("stroke-dasharray", `26 ${length + 40}`);
  const near = { strokeDashoffset: 26, opacity: 0.95 };
  const far = { strokeDashoffset: 26 - length, opacity: 0.95 };
  const whole = !drawing.value!.cuts.length;
  path.animate(whole ? [near, far, near] : [near, far], { duration: whole ? 1100 : 700 });
}
defineExpose({ sendSignal });

const observer = new ResizeObserver(measure);
/** Bölümlerin boyu da kutunun içini kaydırır, hepsi izlenir. İzleme başlayınca hemen ölçülür. */
function observe() {
  observer.disconnect();
  const line = svg.value!.parentElement!;
  observer.observe(line);
  for (const part of line.querySelectorAll(".step-text, .diagnosis, .read")) observer.observe(part);
}
onMounted(observe);
onBeforeUnmount(() => observer.disconnect());
watch(() => JSON.stringify([props.steps, props.unread, props.tested]), observe, { flush: "post" });

/** Değerlerin bir kısmı okunamadıysa son durağın ışığı sarıdır. */
function light({ status }: Knot, i: number): "on" | "warn" | "off" {
  if (status !== "ok") return "off";
  return props.unread && !props.tested && i === props.steps.length - 1 ? "warn" : "on";
}
const SIGN = { on: "M-4.8 .4l3.3 3.5 6.2-7.2", warn: "M0-5.4v6.4M0 5.2v.1", off: "M-4 0h8" };

/** Kesik uçta açılan dört damar: kılıfı ve soyulmuş bakır ucu */
const CORES = [
  { color: "#f3c61c", wire: "M-4-5C3-5 5-10 12-12", copper: "M11-11.7l6-2.3" },
  { color: "#f5f5ef", wire: "M-4-2C5-2 8-4 15-5", copper: "M14-4.8l6-1.5" },
  { color: "#e8761c", wire: "M-4 2C4 2 8 4 13 4.5", copper: "M12 4.4l6 .8" },
  { color: "#2f74bd", wire: "M-4 5C3 5 5 9 10 12", copper: "M9.3 11.3l5 4" },
];
const joined = (paths: string[]) => paths.join("");
/** Işığın kesintisiz gitmesi için parçaların ara başlangıçları atılır. */
const continuous = (paths: string[]) =>
  paths.map((path, i) => (i ? path.slice(path.indexOf("C")) : path)).join("");
</script>

<template>
  <svg ref="svg" class="cable" :class="{ 'cable-down': drawing?.down }" aria-hidden="true">
    <defs>
      <linearGradient id="metal" x2="0" y2="1">
        <stop offset=".3" stop-color="var(--metal)" />
        <stop offset="1" stop-color="var(--metal-dark)" />
      </linearGradient>
    </defs>
    <template v-if="drawing">
      <path
        v-for="{ path, kind } in drawing.drops"
        :key="path"
        :class="`drop drop-${kind}`"
        :d="path"
      />
      <g
        v-for="(paths, kind) in { cold: drawing.cold, live: drawing.live }"
        :key="kind"
        :class="`jacket jacket-${kind}`"
      >
        <path class="jacket-edge" :d="joined(paths)" />
        <path class="jacket-body" :d="joined(paths)" />
        <path class="jacket-shine" :d="joined(paths)" />
      </g>
      <g
        v-for="{ x, y, turn } in drawing.cuts"
        :key="turn"
        :transform="`translate(${x} ${y}) rotate(${turn}) scale(${small ? 0.72 : drawing.down ? 0.8 : 1.15})`"
      >
        <g v-for="{ color, wire, copper } in CORES" :key="color" class="core">
          <path class="core-edge" :d="wire" />
          <path class="core-copper" :d="copper" />
          <path :d="wire" :stroke="color" />
        </g>
        <ellipse class="core-mouth" rx="3" ry="8.5" />
      </g>
      <path ref="signal" class="signal" :d="continuous(drawing.live)" />
      <template v-for="(knot, i) in drawing.knots" :key="i">
        <g
          v-if="knot.status !== 'fail'"
          :transform="`translate(${knot.x} ${knot.y}) scale(${small ? 0.62 : drawing.down ? 0.78 : 1})`"
        >
          <g :transform="drawing.down ? 'rotate(90)' : undefined">
            <path class="nut" d="M-29-12h12v24h-12zM17-12h12v24H17z" />
            <path class="nut-ribs" d="M-26-12v24m3-24v24m3-24v24M20-12v24m3-24v24m3-24v24" />
            <rect class="housing" x="-18" y="-16" width="36" height="32" rx="4" />
          </g>
          <circle :class="`light-${light(knot, i)}`" r="11" />
          <path class="light-sign" :d="SIGN[light(knot, i)]" />
        </g>
      </template>
    </template>
  </svg>
</template>
