/** Cihaz modellerinin kuralları: okunan değerlerin yazılışı ve model formu. */

import type {
  Conversion,
  Device,
  DeviceModel,
  ModelInput,
  ModelKind,
  Place,
  PointValue,
  Protocol,
  Reading,
  RegisterOrder,
  RegisterType,
  Target,
  ValueFormat,
} from "./api";
import { isSnmp } from "./diagnosis.ts";
import { explainRead, hasOrder, isBit, valueText } from "./reading.ts";

export const KIND_LABEL: Record<ModelKind, string> = { MODBUS: "Modbus", SNMP: "SNMP" };

/** Bu protokolle konuşan cihazın modeli ne türdendir? Ping ve TCP'de okunacak değer yoktur. */
export function modelKind(protocol: Protocol): ModelKind | undefined {
  if (isSnmp(protocol)) return "SNMP";
  return protocol === "MODBUS_TCP" ? "MODBUS" : undefined;
}

const number = new Intl.NumberFormat("tr", { maximumFractionDigits: 3 });
const small = new Intl.NumberFormat("tr", { maximumSignificantDigits: 3 });

/** Sayı Türkçe yazılır: 1234.5 → 1.234,5. Yazı olduğu gibi kalır. */
export function pointText({ value, numeric }: Pick<PointValue, "value" | "numeric">): string {
  if (!value) return "(boş)";
  if (!numeric) return value === "NaN" ? "Sayı değil (NaN)" : value;
  if (/^-?\d+$/.test(value)) return number.format(BigInt(value)); // 64 bitlik sayaç yuvarlanmasın
  const parsed = Number(value);
  return (Math.abs(parsed) < 1 ? small : number).format(parsed);
}

/** Okuma testinin sonucu. Çarpan ya da ekleme yazıldıysa modelin değerleri gibi görünür. */
export const readingText = ({ read, computed }: Pick<Reading, "read" | "computed">): string =>
  computed === null ? valueText(read!) : pointText({ value: computed, numeric: true });

/** Listede cihazın altında yazar: okunamayan tek değerin adı ve sebebi, çoksa sayısı */
export function unreadText(device: Device): string | undefined {
  const failed = device.values?.filter(({ failure }) => failure) ?? [];
  if (!failed.length) return undefined;
  if (failed.length > 1) return `${failed.length} değer okunamıyor`;
  return `${failed[0].name}: ${explainRead(device.target as Target, failed[0].failure!).title}`;
}

/** Formda bir değer. İki türün alanları da durur, protokol değişip geri dönünce yazılan kaybolmasın. */
export interface PointDraft {
  key: number;
  name: string;
  unit: string;
  scale: string;
  offset: string;
  registerType: RegisterType;
  registerAddress: number | null;
  format: ValueFormat;
  order: RegisterOrder;
  oid: string;
}
export interface ModelDraft {
  id?: number;
  name: string;
  kind: ModelKind;
  points: PointDraft[];
}

/** Kutuya geri yazılan sayı: 0.0000001 → 0,0000001, 1e-7 değil */
const plain = new Intl.NumberFormat("tr", { useGrouping: false, maximumFractionDigits: 9 });

let lastKey = 0;
/** Yeni değer bir öncekinin tipiyle ve sırasıyla başlar: belgede arka arkaya duranlar genelde aynı tiptedir. */
export const blankPoint = (before?: PointDraft): PointDraft => ({
  key: ++lastKey,
  name: "",
  unit: "",
  scale: "",
  offset: "",
  registerType: before?.registerType ?? "HOLDING_REGISTER",
  registerAddress: null,
  format: before?.format ?? "UINT16",
  order: before?.order ?? "ABCD",
  oid: "",
});

const pointAt = ({ modbus, snmp, scale, offset }: Place & Conversion): PointDraft => ({
  ...blankPoint(),
  ...modbus,
  order: modbus?.order ?? "ABCD",
  oid: snmp?.oid ?? "",
  scale: scale === null || scale === 1 ? "" : plain.format(scale),
  offset: offset ? plain.format(offset) : "",
});
/** Okuma testinde okunan yerle başlayan yeni model */
export const draftFrom = (name: string, place: Place & Conversion): ModelDraft => ({
  name,
  kind: place.snmp ? "SNMP" : "MODBUS",
  points: [pointAt(place)],
});

/** "3. değer: Akım L1". Telefonda bloklar alt alta uzar, aranan değer adından bulunur. */
export const pointTitle = (i: number, name: string) =>
  `${i + 1}. değer${name.trim() && `: ${name.trim()}`}`;

export function toDraft(model?: DeviceModel): ModelDraft {
  if (!model) return { name: "", kind: "MODBUS", points: [blankPoint()] };
  return {
    id: model.id,
    name: model.name,
    kind: model.kind,
    points: model.points.map((point) => ({
      ...pointAt(point),
      name: point.name,
      unit: point.unit ?? "",
    })),
  };
}

/** Çarpan ve ekleme virgülle de noktayla da yazılabilir. Boşsa null, sayı değilse NaN döner. */
export function parseNumber(text: string): number | null {
  const plain = text.trim().replace(",", ".");
  if (!plain) return null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN;
}

/** "1.000" bin de olabilir bir de. Yanlış anlaşılan sayı bütün değerleri değiştirir. */
const AMBIGUOUS = /^-?0*[1-9]\d{0,2}\.\d{3}$/;

/** Çarpan ya da ekleme kutusundaki hata */
export function numberError(text: string): string | undefined {
  if (Number.isNaN(parseNumber(text))) return "Sayı yaz, örneğin 0,1 ya da 10";
  if (AMBIGUOUS.test(text.trim())) return "Bin için 1000 yaz. Ondalıksa virgül kullan: 1,5";
}

/** Sunucuya gitmeden görülen hatalar. Adları sunucununkiyle aynıdır. */
export function draftErrors({ points }: ModelDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  points.forEach((point, i) => {
    for (const name of ["scale", "offset"] as const) {
      const error = numberError(point[name]);
      if (error) errors[`points[${i}].${name}`] = error;
    }
  });
  return errors;
}

export function toInput({ name, kind, points }: ModelDraft): ModelInput {
  return {
    name,
    kind,
    points: points.map((point) => ({
      name: point.name,
      unit: point.unit || null,
      scale: parseNumber(point.scale),
      offset: parseNumber(point.offset),
      ...(kind === "SNMP"
        ? { snmp: { oid: point.oid } }
        : {
            modbus: {
              registerType: point.registerType,
              registerAddress: point.registerAddress,
              format: isBit(point.registerType) ? ("UINT16" as const) : point.format,
              order: hasOrder(point.registerType, point.format) ? point.order : null,
            },
          }),
    })),
  };
}
