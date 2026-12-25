/** Sesli uyarı: cihaz kopunca iki nota aşağı, düzelince iki nota yukarı. Kendiliğinden kapalıdır. */

import { ref } from "vue";
import noteUrl from "./assets/nota.mp3";

const KEY = "netwatch-ses";
const NOTES = { down: [1, 0.75], ok: [0.75, 1] }; // çalma hızı, aynı nota kalınlaşır ya da incelir

export const soundOn = ref(localStorage.getItem(KEY) === "acik");
/** Tarayıcı, sayfaya bir kez dokunulmadan ses çaldırmaz. O ana kadar uyarı duyulmaz. */
export const soundBlocked = ref(false);

let context: AudioContext | undefined;
let note: AudioBuffer | undefined;

async function prepare() {
  context ??= new AudioContext();
  context.onstatechange = () => (soundBlocked.value = context!.state !== "running");
  soundBlocked.value = context.state !== "running";
  void context.resume();
  note ??= await fetch(noteUrl)
    .then((response) => response.arrayBuffer())
    .then((data) => context!.decodeAudioData(data));
}

if (soundOn.value) void prepare();
// Dinlemeyi bırakmaz: ilk dokunuş yetmeyebilir, telefon sesi sonradan da durdurabilir
for (const touch of ["click", "keydown"])
  window.addEventListener(touch, () => void context?.resume());

export function play(kind: keyof typeof NOTES) {
  if (!soundOn.value || !note || context?.state !== "running") return;
  NOTES[kind].forEach((rate, i) => {
    const source = new AudioBufferSourceNode(context!, { buffer: note, playbackRate: rate });
    source.connect(new GainNode(context!, { gain: 2.5 })).connect(context!.destination);
    source.start(context!.currentTime + i * 0.22);
  });
}

export async function toggleSound() {
  soundOn.value = !soundOn.value;
  localStorage.setItem(KEY, soundOn.value ? "acik" : "kapali");
  if (!soundOn.value) return;
  await prepare();
  play("ok"); // nasıl duyulacağı belli olsun
}
