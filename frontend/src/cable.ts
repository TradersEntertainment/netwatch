/**
 * Kablonun yolu. Uçların ve durakların ekrandaki yerinden SVG çizgisi üretir.
 * Ekrandan bağımsızdır: aynı hesap yatayda da (geniş ekran) dikeyde de (telefon) çalışır.
 */

import type { StepStatus } from "./diagnosis.ts";

export interface Point {
  x: number;
  y: number;
}
export interface Knot extends Point {
  status: StepStatus;
}
export interface Cable {
  /** Çalışan parçalar. Soru buradan geçer. */
  live: string[];
  /** Kesikten sonrası ya da hiç bakılmamış hat */
  cold: string[];
  /** Kesik uçlar. turn: damarların baktığı yön, derece */
  cuts: (Point & { turn: number })[];
}

/** Kesiğin iki yanında kalan boşluk */
const GAP = { across: 33, down: 22 };

export function cable(start: Point, knots: Knot[], end: Point, down: boolean): Cable {
  const points: Point[] = [start, ...knots, end];
  const cut = knots.findIndex(({ status }) => status === "fail");
  const dead = knots.every(({ status }) => status === "waiting");
  const live: string[] = [];
  const cold: string[] = [];

  const before = ({ x, y }: Point) =>
    down ? { x, y: y - GAP.down } : { x: x - GAP.across, y: y + 3 };
  const after = ({ x, y }: Point) =>
    down ? { x, y: y + GAP.down } : { x: x + GAP.across, y: y + 3 };

  for (let i = 0; i < points.length - 1; i++) {
    const from = cut >= 0 && i === cut + 1 ? after(points[i]) : points[i];
    const to = i === cut ? before(points[i + 1]) : points[i + 1];
    const part = down ? hanging(from, to) : sagging(from, to);
    (dead || (cut >= 0 && i > cut) ? cold : live).push(part);
  }
  if (cut < 0) return { live, cold, cuts: [] };
  return {
    live,
    cold,
    cuts: [
      { ...before(knots[cut]), turn: down ? 90 : 4 },
      { ...after(knots[cut]), turn: down ? -90 : 176 },
    ],
  };
}

/** İki durak arasında hafifçe sarkan yatay kablo */
function sagging(a: Point, b: Point): string {
  const length = b.x - a.x;
  const x = a.x + length / 2;
  const y = Math.max(a.y, b.y) + Math.min(20, length * 0.055);
  return curve(
    [a.x, a.y],
    [a.x + length * 0.2, a.y, x - length * 0.25, y, x, y],
    [b.x - length * 0.2, b.y, b.x, b.y],
  );
}

/** Aşağı inen kablo. Uzadıkça biraz yana kaçar, cetvelle çizilmiş gibi durmaz. */
function hanging(a: Point, b: Point): string {
  const length = b.y - a.y;
  const x = a.x + Math.min(4, length * 0.02);
  const y = a.y + length / 2;
  return curve(
    [a.x, a.y],
    [a.x, a.y + length * 0.2, x, y - length * 0.25, x, y],
    [b.x, b.y - length * 0.2, b.x, b.y],
  );
}

function curve(from: number[], half: number[], rest: number[]): string {
  const text = (numbers: number[]) => numbers.map((n) => Math.round(n * 10) / 10).join(" ");
  return `M${text(from)}C${text(half)}S${text(rest)}`;
}
