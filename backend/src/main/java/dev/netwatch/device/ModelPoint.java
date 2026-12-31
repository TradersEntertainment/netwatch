package dev.netwatch.device;

import dev.netwatch.read.ModbusPoint;
import dev.netwatch.read.ModbusPoint.RegisterType;
import dev.netwatch.read.ReadPoint;
import dev.netwatch.read.RegisterOrder;
import dev.netwatch.read.SnmpPoint;
import dev.netwatch.read.ValueFormat;
import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import java.math.BigDecimal;

/**
 * Modelin okunacak bir değeri. Modbus'ta register alanları, SNMP'de oid doludur.
 *
 * @param scale         cihazdan gelen sayı bununla çarpılır, örneğin 222 × 0.1 = 22.2 °C
 * @param offset        çarpımdan sonra eklenir, örneğin 722 × 0.1 - 50 = 22.2 °C
 * @param registerOrder yalnızca iki register'lık değerlerde doludur
 */
@Embeddable
public record ModelPoint(
        String name,
        String unit,
        BigDecimal scale,
        @Column(name = "value_offset") BigDecimal offset,
        @Enumerated(EnumType.STRING) RegisterType registerType,
        Integer registerAddress,
        @Enumerated(EnumType.STRING) ValueFormat valueFormat,
        @Enumerated(EnumType.STRING) RegisterOrder registerOrder,
        String oid) {

    /** Aynı yer aynı hesapla mı okunuyor? Ada ve birime bakılmaz. */
    boolean sameSource(ModelPoint other) {
        return equals(new ModelPoint(
                name,
                unit,
                other.scale,
                other.offset,
                other.registerType,
                other.registerAddress,
                other.valueFormat,
                other.registerOrder,
                other.oid));
    }

    Conversion conversion() {
        return new Conversion(scale, offset);
    }

    ReadPoint toReadPoint() {
        return oid != null
                ? new SnmpPoint(oid)
                : new ModbusPoint(registerType, registerAddress, valueFormat, registerOrder);
    }
}
