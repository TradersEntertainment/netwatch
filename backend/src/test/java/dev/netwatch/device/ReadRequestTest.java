package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.check.Protocol;
import dev.netwatch.read.ModbusPoint;
import dev.netwatch.read.ModbusPoint.RegisterType;
import dev.netwatch.read.SnmpPoint;
import dev.netwatch.read.ValueFormat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;

class ReadRequestTest {

    private static final ReadRequest.Modbus REGISTER = new ReadRequest.Modbus(RegisterType.HOLDING_REGISTER, 5, null, null);
    private static final ReadRequest.Snmp OID = new ReadRequest.Snmp(" .1.3.6.1.2.1.1.1.0 ");

    private static TargetRequest target(Protocol protocol) {
        return new TargetRequest("10.0.0.1", protocol, null, null, null, null);
    }

    private static ReadRequest request(TargetRequest target, ReadRequest.Modbus modbus, ReadRequest.Snmp snmp) {
        return new ReadRequest(target, modbus, snmp, null, null);
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.3.6.1.2.1.1.1.0", ".1.3.6.1", " 1.3.6.1 ", "0.0", "2.999.1", "1.3.4294967295"})
    void gecerliOid(String oid) {
        assertThat(new ReadRequest.Snmp(oid).isOidValid()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"1", "sysDescr", "1.3.6.", "1..3", "1.3.a", "3.1", "1.40.1", "1.3.4294967296", "1.3;x"})
    void gecersizOid(String oid) {
        assertThat(new ReadRequest.Snmp(oid).isOidValid()).isFalse();
    }

    @Test
    void okunacakYerProtokoleUymali() {
        assertThat(request(target(Protocol.MODBUS_TCP), REGISTER, null).isPointPresent()).isTrue();
        assertThat(request(target(Protocol.MODBUS_TCP), null, OID).isPointPresent()).isFalse();
        assertThat(request(target(Protocol.SNMP_V2C), null, OID).isPointPresent()).isTrue();
        assertThat(request(target(Protocol.SNMP_V2C), REGISTER, null).isPointPresent()).isFalse();
    }

    @ParameterizedTest
    @EnumSource(names = {"PING", "TCP"})
    void pingVeTcpdeDegerOkunmaz(Protocol protocol) {
        assertThat(request(target(protocol), REGISTER, OID).isPointPresent()).isFalse();
    }

    @Test
    void okunacakYer() {
        assertThat(request(target(Protocol.MODBUS_TCP), REGISTER, null).toPoint())
                .isEqualTo(new ModbusPoint(RegisterType.HOLDING_REGISTER, 5, ValueFormat.UINT16, null));
        assertThat(request(target(Protocol.SNMP_V2C), null, OID).toPoint())
                .isEqualTo(new SnmpPoint("1.3.6.1.2.1.1.1.0"));
    }
}
