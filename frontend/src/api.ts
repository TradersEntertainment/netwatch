import axios from "axios";

export type Protocol = "PING" | "TCP" | "MODBUS_TCP" | "SNMP_V1" | "SNMP_V2C";

export type Reason =
  | "NAME_NOT_FOUND"
  | "NO_ROUTE"
  | "TIMEOUT"
  | "REFUSED"
  | "NO_RESPONSE"
  | "CONNECTION_CLOSED"
  | "PROTOCOL_ERROR"
  | "GATEWAY_TARGET"
  | "DEVICE_ERROR"
  | "COMMUNITY_UNREADABLE"
  | "CHECK_FAILED";

/** Neye bakılacak? Protokolün kullanmadığı alanlar boştur. */
export interface Target {
  address: string;
  protocol: Protocol;
  port: number | null;
  unitId: number | null;
  /** Yalnızca yazılınca gider. Kayıtlı community bir paroladır, sunucu onu geri yollamaz. */
  community?: string | null;
  timeoutMs: number | null;
}

/** Bir kontrolün sonucu. reason boşsa cihaz cevap verdi. */
export interface Result {
  checkedAt: string;
  reason: Reason | null;
  latencyMs: number | null;
  pingReplied: boolean | null;
  detail: string | null;
}

export type RegisterType = "COIL" | "DISCRETE_INPUT" | "HOLDING_REGISTER" | "INPUT_REGISTER";
export type ValueFormat = "UINT16" | "INT16" | "UINT32" | "INT32" | "FLOAT32";
/** 32 bitlik sayının baytları hangi sırayla gelir? A en büyük, D en küçük bayttır. */
export type RegisterOrder = "ABCD" | "CDAB" | "BADC" | "DCBA";

export type ReadFailure =
  | "NO_SUCH_POINT"
  | "UNSUPPORTED_TYPE"
  | "REJECTED"
  | "BUSY"
  | "DEVICE_ERROR"
  | "GATEWAY_TARGET"
  | "NO_ANSWER"
  | "CONNECTION_LOST"
  | "NOT_ASKED"
  | "PROTOCOL_ERROR"
  | "READ_FAILED";

/** Cihazın neresinden okunacak? Protokole göre modbus ya da snmp doludur. */
export interface Place {
  modbus?: {
    registerType: RegisterType;
    registerAddress: number | null;
    format: ValueFormat;
    /** Tek register'lık değerlerde boştur. */
    order: RegisterOrder | null;
  } | null;
  snmp?: { oid: string } | null;
}

/** Cihazdan gelen sayı scale ile çarpılır, sonra offset eklenir. Boşlarsa sayı olduğu gibi kalır. */
export interface Conversion {
  scale: number | null;
  offset: number | null;
}

export interface ReadInput extends Place, Conversion {
  target: Target;
}

/** Okunan değer ya da okunamama sebebi. failure boşsa değer okundu. */
export interface ReadOutcome {
  value: string | null;
  type: string | null;
  raw: string | null;
  latencyMs: number | null;
  failure: ReadFailure | null;
  detail: string | null;
}

/** Okuma testi. Erişim tamam değilse okumaya geçilmemiştir, read boştur. */
export interface Reading {
  access: Result;
  read: ReadOutcome | null;
  /** Çarpan ve ekleme uygulanmış sayı. İkisi de yazılmadıysa ya da değer sayı değilse boştur. */
  computed: string | null;
}

export type ModelKind = "MODBUS" | "SNMP";

/** Modelin okunacak bir değeri */
export interface ModelPoint extends Place, Conversion {
  name: string;
  unit: string | null;
}

/** Cihaz modeli: o modelden hangi değerler nereden okunur? Aynı modeldeki cihazlar paylaşır. */
export interface ModelInput {
  name: string;
  kind: ModelKind;
  points: ModelPoint[];
}
export interface DeviceModel extends ModelInput {
  id: number;
}

/** Modelin bir değerinin son okunuşu. failure boşsa değer okundu. */
export interface PointValue {
  name: string;
  unit: string | null;
  value: string | null;
  /** Değer sayı mı? Değilse olduğu gibi gösterilir. */
  numeric: boolean;
  failure: ReadFailure | null;
  detail: string | null;
}

export interface DeviceInput {
  name: string;
  target: Target;
  /** Boşsa yalnızca erişime bakılır, değer okunmaz. */
  modelId: number | null;
  intervalSeconds: number | null;
  latencyWarnMs: number | null;
  enabled: boolean;
}

export interface Device extends DeviceInput {
  id: number;
  state: "OK" | "UYARI" | "ERISILEMEZ" | "DUZELDI" | null;
  consecutiveFailures: number;
  last: Result | null;
  /** Şimdiki ayarıyla en son ne zaman cevap verdi? Hiç vermediyse boştur. */
  lastAnsweredAt: string | null;
  /** Son kopmanın ilk hatası. Cihaz düzelse de kalır, hiç hata olmadıysa boştur. */
  firstFailedAt: string | null;
  /** Modelin değerleri. Cihaza erişilemezse son okunanlar kalır. */
  values: PointValue[] | null;
  valuesReadAt: string | null;
}

const http = axios.create({ baseURL: "/api", timeout: 30_000 });
/** Cihaz yavaşsa ya da aynı hatta başka bir okuma sürüyorsa cevap gecikir. */
const patient = { timeout: 60_000 };

/** Ne kadar bekleneceğini store.ts bilir: ilk liste gecikebilir, sonrakiler hemen gelir. */
export const listDevices = (timeout: number) =>
  http.get<Device[]>("/devices", { timeout }).then((r) => r.data);
export const createDevice = (input: DeviceInput) =>
  http.post<Device>("/devices", input).then((r) => r.data);
export const updateDevice = (id: number, input: DeviceInput) =>
  http.put<Device>(`/devices/${id}`, input).then((r) => r.data);
export const deleteDevice = (id: number) => http.delete(`/devices/${id}`);
export const checkDevice = (id: number) =>
  http.post<Device>(`/devices/${id}/check`, undefined, patient).then((r) => r.data);
export const lastResults = (id: number) =>
  http.get<Result[]>(`/devices/${id}/results`).then((r) => r.data);
/** deviceId: community yazılmadıysa kayıtlısı kullanılacak cihaz */
export const tryTarget = (target: Target, deviceId?: number) =>
  http.post<Result>("/check", target, { ...patient, params: { deviceId } }).then((r) => r.data);

export const listModels = () => http.get<DeviceModel[]>("/models").then((r) => r.data);
export const createModel = (input: ModelInput) =>
  http.post<DeviceModel>("/models", input).then((r) => r.data);
export const updateModel = (id: number, input: ModelInput) =>
  http.put<DeviceModel>(`/models/${id}`, input).then((r) => r.data);
export const deleteModel = (id: number) => http.delete(`/models/${id}`);

export const readValue = (input: ReadInput, deviceId: number) =>
  http.post<Reading>("/read", input, { ...patient, params: { deviceId } }).then((r) => r.data);

/** Panel ne istiyor? İlk açılışta kullanıcı oluşturmayı, sonrasında onunla girişi. */
export type Entry = "setup" | "login";
/** Sunucu isteği giriş yapılmadığı için mi geri çevirdi? */
export function entryNeeded(error: unknown): Entry | undefined {
  if (!axios.isAxiosError(error) || error.response?.status !== 401) return undefined;
  return error.response.data?.setup ? "setup" : "login";
}
export const setUp = (name: string, password: string) => http.post("/setup", { name, password });
export const signIn = (name: string, password: string) => http.post("/login", { name, password });
export const signOut = () => http.post("/logout");

/** Sunucunun hatası: genel mesaj ve alan alan açıklamalar. */
export function readError(error: unknown): { message: string; fields: Record<string, string> } {
  if (axios.isAxiosError(error) && error.response) {
    const { detail, fields } = error.response.data ?? {};
    return { message: detail ?? "Sunucu isteği yapamadı", fields: fields ?? {} };
  }
  const late = axios.isAxiosError(error) && error.code === "ECONNABORTED";
  return {
    message: late ? "Cevap zamanında gelmedi, biraz sonra yeniden dene" : "Sunucuya ulaşılamadı",
    fields: {},
  };
}
