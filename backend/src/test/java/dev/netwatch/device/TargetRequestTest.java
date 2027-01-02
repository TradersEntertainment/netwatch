package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class TargetRequestTest {

    @ParameterizedTest
    @ValueSource(strings = {"192.168.1.10", " 10.0.0.1 ", "::1", "fe80::1", "host.docker.internal", "plc-3", "a"})
    void gecerliAdres(String address) {
        assertThat(address).matches(TargetRequest.ADDRESS);
    }

    @ParameterizedTest
    @ValueSource(strings = {"192.168.1", "300.1.1.1", "1", "-f", "a b", "plc-", "http://a", "a;reboot"})
    void gecersizAdres(String address) {
        assertThat(address).doesNotMatch(TargetRequest.ADDRESS);
    }

    @ParameterizedTest
    @CsvSource(
            nullValues = "yok",
            value = {
                "PING,       yok, yok",
                "MODBUS_TCP, 502, 1",
                "SNMP_V2C,   161, yok",
            })
    void bosAlanlarProtokoleGoreDolar(Protocol protocol, Integer port, Integer unitId) {
        CheckTarget target = new TargetRequest("10.0.0.1", protocol, null, null, " ", null).toTarget(null);
        assertThat(target.port()).isEqualTo(port);
        assertThat(target.unitId()).isEqualTo(unitId);
    }

    /** Kayıt satırlarına ve hata mesajlarına nesnenin kendisi yazılabilir. */
    @Test
    void communityYaziyaDokulmez() {
        Secret secret = new Secret("şifreli", "gizli-ad");
        TargetRequest request = new TargetRequest("10.0.0.1", Protocol.SNMP_V2C, null, null, "gizli-ad", null);
        assertThat(request.toString() + request.toTarget(secret) + secret)
                .contains("10.0.0.1")
                .doesNotContain("gizli-ad");
    }
}
