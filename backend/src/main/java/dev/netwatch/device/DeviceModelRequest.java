package dev.netwatch.device;

import dev.netwatch.read.ValueFormat;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/** Cihaz modeli formu. */
public record DeviceModelRequest(
        @NotBlank(message = "Ad yaz") @Size(max = 100, message = "Ad en fazla 100 karakter olabilir") String name,
        @NotNull(message = "Protokol seç") ModelKind kind,
        @NotEmpty(message = "En az bir değer ekle") @Size(max = 50, message = "En fazla 50 değer eklenebilir")
                List<@NotNull @Valid Point> points) {

    /** Okunacak yer, okuma testindekiyle aynı biçimde yazılır: türe göre modbus ya da snmp doludur. */
    public record Point(
            @NotBlank(message = "Ad yaz") @Size(max = 60, message = "Ad en fazla 60 karakter olabilir") String name,
            @Size(max = 20, message = "Birim en fazla 20 karakter olabilir") String unit,
            @Digits(integer = 9, fraction = 9, message = "Çarpan çok uzun") BigDecimal scale,
            @Valid ReadRequest.Modbus modbus,
            @Valid ReadRequest.Snmp snmp) {

        @AssertTrue(message = "Çarpan 0 olamaz")
        public boolean isScaleUsable() {
            return scale == null || scale.signum() != 0;
        }

        private ModelPoint toPoint(ModelKind kind) {
            BigDecimal factor = scale == null ? BigDecimal.ONE : scale;
            String unitText = unit == null || unit.isBlank() ? null : unit.strip();
            if (kind == ModelKind.SNMP) {
                return new ModelPoint(name.strip(), unitText, factor, null, null, null, snmp.withoutLeadingDot());
            }
            ValueFormat format = modbus.format() != null ? modbus.format() : ValueFormat.UINT16;
            return new ModelPoint(
                    name.strip(), unitText, factor, modbus.registerType(), modbus.registerAddress(), format, null);
        }
    }

    @AssertTrue(message = "Modbus modelinde register, SNMP modelinde OID yaz")
    public boolean isPointsMatchKind() {
        if (kind == null || points == null) {
            return true; // onların kendi hatası var
        }
        return points.stream()
                .allMatch(point -> point == null || (kind == ModelKind.SNMP ? point.snmp() : point.modbus()) != null);
    }

    List<ModelPoint> toPoints() {
        return points.stream().map(point -> point.toPoint(kind)).toList();
    }
}
