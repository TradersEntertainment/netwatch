package dev.netwatch.device;

import dev.netwatch.read.ModbusPoint;
import dev.netwatch.read.ModbusPoint.RegisterType;
import dev.netwatch.read.ReadPoint;
import dev.netwatch.read.SnmpPoint;
import dev.netwatch.read.ValueFormat;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import java.math.BigDecimal;

/**
 * Modelin okunacak bir değeri. Modbus'ta register alanları, SNMP'de oid doludur.
 *
 * @param scale cihazdan gelen sayı bununla çarpılır, örneğin 222 × 0.1 = 22.2 °C
 */
@Embeddable
public record ModelPoint(
        String name,
        String unit,
        BigDecimal scale,
        @Enumerated(EnumType.STRING) RegisterType registerType,
        Integer registerAddress,
        @Enumerated(EnumType.STRING) ValueFormat valueFormat,
        String oid) {

    /** Aynı yer aynı çarpanla mı okunuyor? Ada ve birime bakılmaz. */
    boolean sameSource(ModelPoint other) {
        return equals(new ModelPoint(
                name, unit, other.scale, other.registerType, other.registerAddress, other.valueFormat, other.oid));
    }

    ReadPoint toReadPoint() {
        return oid != null ? new SnmpPoint(oid) : new ModbusPoint(registerType, registerAddress, valueFormat);
    }
}
