package dev.netwatch.device;

import dev.netwatch.check.Protocol;

/** Modelin değerleri neyle okunur? SNMP'nin sürümü modele değil cihaza aittir. */
public enum ModelKind {
    MODBUS,
    SNMP;

    /** Ping ve TCP'de okunacak değer yoktur, null döner. */
    static ModelKind of(Protocol protocol) {
        if (protocol.isSnmp()) {
            return SNMP;
        }
        return protocol == Protocol.MODBUS_TCP ? MODBUS : null;
    }
}
