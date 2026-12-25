package dev.netwatch.read;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.FakeAgent;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import dev.netwatch.check.SnmpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.function.Consumer;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.snmp4j.PDU;
import org.snmp4j.smi.Counter64;
import org.snmp4j.smi.Gauge32;
import org.snmp4j.smi.Integer32;
import org.snmp4j.smi.IpAddress;
import org.snmp4j.smi.Null;
import org.snmp4j.smi.OID;
import org.snmp4j.smi.OctetString;
import org.snmp4j.smi.TimeTicks;
import org.snmp4j.smi.Variable;
import org.snmp4j.smi.VariableBinding;

class SnmpReaderTest {

    private static final SnmpPoint SYS_DESCR = new SnmpPoint("1.3.6.1.2.1.1.1.0");

    private static ReadOutcome read(String community, Consumer<PDU> answer) throws Exception {
        return read(Protocol.SNMP_V2C, community, answer);
    }

    private static ReadOutcome read(Protocol version, String community, Consumer<PDU> answer) throws Exception {
        SnmpClient client = new SnmpClient();
        try (FakeAgent agent = new FakeAgent(answer)) {
            CheckTarget device = new CheckTarget(
                    "127.0.0.1", version, agent.port(), null, community, Duration.ofMillis(300));
            return new SnmpReader(client).open(device).read(SYS_DESCR);
        } finally {
            client.close();
        }
    }

    private static ReadOutcome read(Variable value) throws Exception {
        return read("public", response -> response.get(0).setVariable(value));
    }

    private static OctetString utf8(String text) {
        return new OctetString(text.getBytes(StandardCharsets.UTF_8));
    }

    static Stream<Arguments> degerler() {
        return Stream.of(
                Arguments.of(utf8("Kazan dairesi\nçatı katı"), "Kazan dairesi\nçatı katı", "OCTET STRING"),
                Arguments.of(utf8(""), "", "OCTET STRING"),
                Arguments.of(utf8("Loopback Interface 1\0"), "Loopback Interface 1", "OCTET STRING"),
                Arguments.of(new OctetString(new byte[] {0x40, 0, 0, 0}), "40:00:00:00", "OCTET STRING"),
                Arguments.of(
                        new OctetString(new byte[] {0, 0x1B, 0x2C, (byte) 0xFF, 5, 6}),
                        "00:1b:2c:ff:05:06",
                        "OCTET STRING"),
                Arguments.of(new Integer32(-5), "-5", "Integer32"),
                Arguments.of(new Gauge32(4_000_000_000L), "4000000000", "Gauge"),
                Arguments.of(new Counter64(-1), "18446744073709551615", "Counter64"),
                Arguments.of(new IpAddress("10.0.0.1"), "10.0.0.1", "IpAddress"),
                Arguments.of(new OID("1.3.6.1.4.1.8072"), "1.3.6.1.4.1.8072", "OBJECT IDENTIFIER"),
                Arguments.of(new TimeTicks(360_000), "01:00:00", "TimeTicks"),
                Arguments.of(new TimeTicks(18_000_000), "2 gün 02:00:00", "TimeTicks"));
    }

    @ParameterizedTest
    @MethodSource("degerler")
    void degerOkunur(Variable value, String text, String type) throws Exception {
        ReadOutcome outcome = read(value);
        assertThat(outcome.failure()).isNull();
        assertThat(outcome.value()).isEqualTo(text);
        assertThat(outcome.type()).isEqualTo(type);
        assertThat(outcome.latencyMs()).isPositive();
    }

    @Test
    void cihazdaOlmayanOid() throws Exception {
        for (Variable none : new Variable[] {Null.noSuchObject, Null.noSuchInstance}) {
            ReadOutcome outcome = read(none);
            assertThat(outcome.value()).isNull();
            assertThat(outcome.failure()).isEqualTo(ReadFailure.NO_SUCH_POINT);
            assertThat(outcome.detail()).isEqualTo(none.toString());
        }
    }

    @ParameterizedTest
    @CsvSource({"2, NO_SUCH_POINT", "5, DEVICE_ERROR", "6, REJECTED", "16, REJECTED"})
    void hataDurumuSebebeCevrilir(int status, ReadFailure failure) throws Exception {
        ReadOutcome outcome = read("public", response -> response.setErrorStatus(status));
        assertThat(outcome.value()).isNull();
        assertThat(outcome.failure()).isEqualTo(failure);
        assertThat(outcome.detail()).startsWith("SNMP hatası: ");
    }

    /** v1'de "böyle bir OID yok" cevabı ayrı bir değer değil, hata durumudur (noSuchName). */
    @Test
    void surum1denDeOkunur() throws Exception {
        Consumer<PDU> name = response -> response.get(0).setVariable(utf8("Eski anahtar"));
        assertThat(read(Protocol.SNMP_V1, "public", name).value()).isEqualTo("Eski anahtar");
        ReadOutcome none = read(Protocol.SNMP_V1, "public", response -> response.setErrorStatus(PDU.noSuchName));
        assertThat(none.failure()).isEqualTo(ReadFailure.NO_SUCH_POINT);
    }

    @Test
    void baskaOidninCevabiDegerSayilmaz() throws Exception {
        ReadOutcome outcome = read(
                "public",
                response -> response.set(0, new VariableBinding(new OID("1.3.6.1.2.1.1.5.0"), new Integer32(1))));
        assertThat(outcome.failure()).isEqualTo(ReadFailure.PROTOCOL_ERROR);
    }

    @Test
    void susanCihaz() throws Exception {
        assertThat(read("yanlis", response -> {}).failure()).isEqualTo(ReadFailure.NO_ANSWER);
    }
}
