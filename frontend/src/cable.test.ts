import assert from "node:assert/strict";
import { test } from "node:test";
import { cable, type Knot } from "./cable.ts";
import type { StepStatus } from "./diagnosis.ts";

const start = { x: 0, y: 50 };
const end = { x: 500, y: 50 };
const knots = (...all: StepStatus[]): Knot[] =>
  all.map((status, i) => ({ x: 100 * (i + 1), y: 50, status }));

/** Yolun başladığı ve bittiği x */
const reach = (path: string) => {
  const numbers = path.match(/-?[\d.]+/g)!.map(Number);
  return [numbers[0], numbers.at(-2)];
};

test("çalışan cihazda kablo baştan sona sağlamdır", () => {
  const { live, cold, cuts } = cable(start, knots("ok", "ok", "ok"), end, false);
  assert.equal(live.length, 4);
  assert.deepEqual([cold, cuts], [[], []]);
  assert.deepEqual([reach(live[0])[0], reach(live[3])[1]], [0, 500]);
});

test("değer henüz okunmadıysa kablo yine sağlamdır", () => {
  assert.equal(cable(start, knots("ok", "ok", "waiting"), end, false).cold.length, 0);
});

test("kablo takılan adımda kesilir, sonrası sönüktür", () => {
  const { live, cold, cuts } = cable(start, knots("ok", "fail", "waiting"), end, false);
  assert.equal(live.length, 2);
  assert.equal(cold.length, 2);
  assert.deepEqual(
    cuts.map(({ x }) => x),
    [167, 233], // adımın iki yanı
  );
  assert.equal(reach(live[1])[1], 167);
  assert.equal(reach(cold[0])[0], 233);
});

test("ilk ve son adımda da kesilir", () => {
  const first = cable(start, knots("fail", "waiting"), end, false);
  assert.deepEqual([first.live.length, first.cold.length], [1, 2]);
  const last = cable(start, knots("ok", "fail"), end, false);
  assert.deepEqual([last.live.length, last.cold.length], [2, 1]);
});

test("hiç bakılmamış hat baştan sona sönüktür", () => {
  const { live, cold, cuts } = cable(start, knots("waiting", "waiting"), end, false);
  assert.deepEqual([live.length, cold.length, cuts.length], [0, 3, 0]);
});

test("telefonda kesik yukarı ve aşağı açılır", () => {
  const column: Knot[] = [{ x: 28, y: 200, status: "fail" }];
  const { cuts } = cable({ x: 28, y: 0 }, column, { x: 28, y: 400 }, true);
  assert.deepEqual(cuts, [
    { x: 28, y: 178, turn: 90 },
    { x: 28, y: 222, turn: -90 },
  ]);
});
