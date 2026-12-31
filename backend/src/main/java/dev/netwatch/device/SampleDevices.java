package dev.netwatch.device;

import dev.netwatch.check.Protocol;
import dev.netwatch.read.ModbusPoint.RegisterType;
import dev.netwatch.read.ValueFormat;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Boş veritabanına örnek modeller ve cihazlar ekler: dördü simülatörlere bakar ve çalışır,
 * dördünün ayarı bilerek yanlıştır. Adresler docker-compose.yml dosyasındaki sanal ağdandır.
 */
@Component
@ConditionalOnProperty("netwatch.sample-devices")
class SampleDevices implements ApplicationRunner {

    private static final String MODBUS = "198.51.100.10";
    private static final String SNMP = "198.51.100.20";
    private static final String NOBODY = "198.51.100.99";

    private static final BigDecimal TENTH = new BigDecimal("0.1");

    private final DeviceService devices;
    private final DeviceModelService models;

    SampleDevices(DeviceService devices, DeviceModelService models) {
        this.devices = devices;
        this.models = models;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!devices.isEmpty() || !models.list().isEmpty()) {
            return;
        }
        Long meter = add(
                "Örnek enerji analizörü",
                ModelKind.MODBUS,
                register("Gerilim L1", "V", null, 0, ValueFormat.FLOAT32),
                register("Akım L1", "A", null, 6, ValueFormat.FLOAT32),
                register("Aktif güç", "kW", null, 12, ValueFormat.FLOAT32),
                register("Frekans", "Hz", null, 18, ValueFormat.FLOAT32),
                register("Tüketim", "kWh", TENTH, 20, ValueFormat.UINT32));
        Long sensor = add(
                "Örnek sıcaklık ve nem sensörü",
                ModelKind.MODBUS,
                register("Sıcaklık", "°C", TENTH, 0, ValueFormat.INT16),
                register("Nem", "%", TENTH, 1, ValueFormat.INT16));
        Long networkSwitch = add(
                "Örnek ağ anahtarı",
                ModelKind.SNMP,
                oid("Cihazın adı", "1.3.6.1.2.1.1.5.0"),
                oid("Açık kalma süresi", "1.3.6.1.2.1.1.3.0"),
                oid("Port sayısı", "1.3.6.1.2.1.2.1.0"));

        add("Enerji analizörü", MODBUS, Protocol.MODBUS_TCP, 5020, 1, null, meter);
        add("Sıcaklık sensörü", MODBUS, Protocol.MODBUS_TCP, 5020, 2, null, sensor);
        add("Ağ anahtarı", SNMP, Protocol.SNMP_V2C, 1161, null, "public", networkSwitch);
        add("Eski anahtar", SNMP, Protocol.SNMP_V1, 1161, null, "public", networkSwitch);
        add("Örnek: yanlış port", MODBUS, Protocol.MODBUS_TCP, 5099, 1, null, null);
        add("Örnek: yanlış Slave ID", MODBUS, Protocol.MODBUS_TCP, 5020, 9, null, null);
        add("Örnek: yanlış community", SNMP, Protocol.SNMP_V2C, 1161, null, "yanlis", null);
        add("Örnek: olmayan cihaz", NOBODY, Protocol.PING, null, null, null, null);
    }

    private void add(
            String name, String ip, Protocol protocol, Integer port, Integer unitId, String community, Long modelId) {
        TargetRequest target = new TargetRequest(ip, protocol, port, unitId, community, 2000);
        devices.create(new DeviceRequest(name, target, modelId, 10, 500, true));
    }

    private Long add(String name, ModelKind kind, DeviceModelRequest.Point... points) {
        return models.create(new DeviceModelRequest(name, kind, List.of(points))).id();
    }

    private static DeviceModelRequest.Point register(
            String name, String unit, BigDecimal scale, int address, ValueFormat format) {
        ReadRequest.Modbus place = new ReadRequest.Modbus(RegisterType.INPUT_REGISTER, address, format, null);
        return new DeviceModelRequest.Point(name, unit, scale, null, place, null);
    }

    private static DeviceModelRequest.Point oid(String name, String oid) {
        return new DeviceModelRequest.Point(name, null, null, null, null, new ReadRequest.Snmp(oid));
    }
}
