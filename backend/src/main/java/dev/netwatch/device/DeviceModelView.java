package dev.netwatch.device;

import java.math.BigDecimal;
import java.util.List;

/** Cihaz modelinin ekrana giden hâli. Formdan geldiği biçimdedir, düzenlenip aynen geri yollanabilir. */
public record DeviceModelView(Long id, String name, ModelKind kind, List<Point> points) {

    public record Point(
            String name,
            String unit,
            BigDecimal scale,
            BigDecimal offset,
            ReadRequest.Modbus modbus,
            ReadRequest.Snmp snmp) {}

    static DeviceModelView of(DeviceModel model) {
        List<Point> points = model.getPoints().stream()
                .map(point -> new Point(
                        point.name(),
                        point.unit(),
                        point.scale(),
                        point.offset(),
                        point.oid() != null
                                ? null
                                : new ReadRequest.Modbus(
                                        point.registerType(),
                                        point.registerAddress(),
                                        point.valueFormat(),
                                        point.registerOrder()),
                        point.oid() != null ? new ReadRequest.Snmp(point.oid()) : null))
                .toList();
        return new DeviceModelView(model.getId(), model.getName(), model.getKind(), points);
    }
}
