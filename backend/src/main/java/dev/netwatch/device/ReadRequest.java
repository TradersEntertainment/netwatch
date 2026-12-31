package dev.netwatch.device;

import dev.netwatch.read.ModbusPoint;
import dev.netwatch.read.ModbusPoint.RegisterType;
import dev.netwatch.read.ReadPoint;
import dev.netwatch.read.RegisterOrder;
import dev.netwatch.read.SnmpPoint;
import dev.netwatch.read.ValueFormat;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.Arrays;

/** Okuma testi: hangi cihazdan ne okunacak? Protokole göre modbus ya da snmp dolu gelir. */
public record ReadRequest(
        @NotNull(message = "Adres yaz") @Valid TargetRequest target,
        @Valid Modbus modbus,
        @Valid Snmp snmp,
        @Digits(integer = 9, fraction = 9, message = Conversion.SCALE_TOO_LONG) BigDecimal scale,
        @Digits(integer = 9, fraction = 9, message = Conversion.OFFSET_TOO_LONG) BigDecimal offset) {

    public record Modbus(
            @NotNull(message = "Register tipi seç") RegisterType registerType,
            @NotNull(message = "Register adresi yaz")
                    @Min(value = 0, message = "Register adresi 0 ile 65535 arasında olmalı")
                    @Max(value = 65535, message = "Register adresi 0 ile 65535 arasında olmalı")
                    Integer registerAddress,
            ValueFormat format,
            RegisterOrder order) {

        ModbusPoint toPoint() {
            return new ModbusPoint(
                    registerType, registerAddress, format != null ? format : ValueFormat.UINT16, order);
        }
    }

    public record Snmp(@NotBlank(message = "OID yaz") @Size(max = 500, message = "OID çok uzun") String oid) {

        private static final long LARGEST_PART = 4_294_967_295L;

        /** Boş OID'ye burada kızılmaz, ona "OID yaz" denir. */
        @AssertTrue(message = "OID sayı ve noktadan oluşur, örneğin 1.3.6.1.2.1.1.1.0")
        public boolean isOidValid() {
            if (oid == null || oid.isBlank()) {
                return true;
            }
            String text = withoutLeadingDot();
            if (!text.matches("[0-2](\\.\\d{1,10}){1,127}")) {
                return false;
            }
            long[] parts = Arrays.stream(text.split("\\.")).mapToLong(Long::parseLong).toArray();
            // İlk iki sayı tek bayta sığdırılır, bu yüzden 0 ve 1'in altında en çok 40 dal vardır.
            return Arrays.stream(parts).allMatch(part -> part <= LARGEST_PART) && (parts[0] == 2 || parts[1] < 40);
        }

        /** Birçok araç OID'yi başında noktayla yazar. */
        String withoutLeadingDot() {
            String text = oid.strip();
            return text.startsWith(".") ? text.substring(1) : text;
        }
    }

    @AssertTrue(message = "Modbus için register, SNMP için OID yaz. Ping ve TCP'de değer okunmaz")
    public boolean isPointPresent() {
        if (target == null || target.protocol() == null) {
            return true; // "Protokol seç" deniyor zaten
        }
        return switch (target.protocol()) {
            case MODBUS_TCP -> modbus != null;
            case SNMP_V1, SNMP_V2C -> snmp != null;
            case PING, TCP -> false;
        };
    }

    @AssertTrue(message = Conversion.SCALE_ZERO)
    public boolean isScaleUsable() {
        return Conversion.usable(scale);
    }

    /** Model kaydedilince değer nasıl hesaplanacaksa testte de öyle hesaplanır. */
    Conversion conversion() {
        return Conversion.of(scale, offset);
    }

    ReadPoint toPoint() {
        if (target.protocol().isSnmp()) {
            return new SnmpPoint(snmp.withoutLeadingDot());
        }
        return modbus.toPoint();
    }
}
