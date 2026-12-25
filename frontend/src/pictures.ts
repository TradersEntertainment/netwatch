/** Listede ve hattın ucunda cihazı tanıtan resimler */

import type { Protocol } from "./api";
import modbus from "./assets/modbus.webp";
import ping from "./assets/ping.webp";
import snmp from "./assets/snmp.webp";
import tcp from "./assets/tcp.webp";

export const PICTURE: Record<Protocol, string> = {
  PING: ping,
  TCP: tcp,
  MODBUS_TCP: modbus,
  SNMP_V1: snmp,
  SNMP_V2C: snmp,
};
