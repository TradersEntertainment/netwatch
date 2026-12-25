package dev.netwatch.check;

import static dev.netwatch.FakeServer.frame;
import static dev.netwatch.FakeServer.modbus;
import static dev.netwatch.FakeServer.readQuestion;
import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.FakeServer;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class ModbusCheckerTest {

    private static final int[] VALUE = {3, 2, 0, 42}; // "register 0'da 42 var"

    private static CheckOutcome check(int port, int unitId) throws Exception {
        CheckTarget target =
                new CheckTarget("127.0.0.1", Protocol.MODBUS_TCP, port, unitId, null, Duration.ofMillis(300));
        return new ModbusChecker().check(InetAddress.getLoopbackAddress(), target);
    }

    private static CheckOutcome checkAgainst(FakeServer.Behaviour behaviour) throws Exception {
        try (FakeServer server = new FakeServer(behaviour)) {
            return check(server.port(), 1);
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 200, 255})
    void degerDonenCihazErisilebilir(int unitId) throws Exception {
        try (FakeServer server = new FakeServer(modbus(VALUE))) {
            CheckOutcome outcome = check(server.port(), unitId);
            assertThat(outcome.reason()).isNull();
            assertThat(outcome.latencyMs()).isPositive();
        }
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3, 6})
    void soruyuReddedenCihazDaErisilebilir(int code) throws Exception {
        assertThat(checkAgainst(modbus(0x83, code)).reachable()).isTrue();
    }

    @ParameterizedTest
    @CsvSource({"4, DEVICE_ERROR", "10, GATEWAY_TARGET", "11, GATEWAY_TARGET"})
    void hataKoduSebebeCevrilir(int code, Reason reason) throws Exception {
        CheckOutcome outcome = checkAgainst(modbus(0x83, code));
        assertThat(outcome.reason()).isEqualTo(reason);
        assertThat(outcome.detail()).isEqualTo("Modbus hata kodu " + code);
    }

    @Test
    void portuAcikAmaSusanCihaz() throws Exception {
        assertThat(checkAgainst(socket -> Thread.sleep(1000)).reason()).isEqualTo(Reason.NO_RESPONSE);
    }

    @Test
    void cevapVermedenKapatanCihaz() throws Exception {
        assertThat(checkAgainst(FakeServer::readQuestion).reason()).isEqualTo(Reason.CONNECTION_CLOSED);
    }

    @Test
    void kabulEderEtmezKapatanCihaz() throws Exception {
        assertThat(checkAgainst(socket -> {}).reason()).isEqualTo(Reason.CONNECTION_CLOSED);
    }

    @Test
    void yarimCevap() throws Exception {
        CheckOutcome outcome =
                checkAgainst(socket -> socket.getOutputStream().write(readQuestion(socket), 0, 5));
        assertThat(outcome.reason()).isEqualTo(Reason.CONNECTION_CLOSED);
    }

    @Test
    void modbusOlmayanServis() throws Exception {
        CheckOutcome outcome = checkAgainst(socket -> {
            readQuestion(socket);
            socket.getOutputStream().write("HTTP/1.1 400 Bad Request\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
        });
        assertThat(outcome.reason()).isEqualTo(Reason.PROTOCOL_ERROR);
    }

    @Test
    void baskaSorununCevabi() throws Exception {
        CheckOutcome outcome = checkAgainst(socket -> {
            byte[] question = readQuestion(socket);
            socket.getOutputStream().write(frame(question[0], question[1] + 1, question[6], VALUE));
        });
        assertThat(outcome.reason()).isEqualTo(Reason.PROTOCOL_ERROR);
    }

    @Test
    void baskaBiriminCevabi() throws Exception {
        CheckOutcome outcome = checkAgainst(socket -> {
            byte[] question = readQuestion(socket);
            socket.getOutputStream().write(frame(question[0], question[1], 7, VALUE));
        });
        assertThat(outcome.reason()).isEqualTo(Reason.PROTOCOL_ERROR);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "Premature end of stream (Message truncated) - null",
                "General exception - failed to read - Connection reset",
                "General exception - failed to read - Kurulan bir bağlantı, ana makinenizdeki yazılım tarafından iptal edildi",
                "I/O socket exception - failed to write - Broken pipe",
                "I/O socket exception - failed to write - An established connection was aborted by the software in your host machine",
            })
    void kopanBaglantiIsletimSistemininDilindenBagimsizTaninir(String message) {
        assertThat(ModbusClient.readFailure(message)).isEqualTo(Reason.CONNECTION_CLOSED);
    }

    @ParameterizedTest
    @ValueSource(
            strings = {
                "General exception - failed to read - Index 8 out of bounds for length 8",
                "General exception - failed to read - Invalid response format",
                "General exception - failed to read - null",
                "General exception - failed to read - -3",
            })
    void cozulemeyenCevapModbusDegildir(String message) {
        assertThat(ModbusClient.readFailure(message)).isEqualTo(Reason.PROTOCOL_ERROR);
    }

    @Test
    void kapaliPort() throws Exception {
        FakeServer server = new FakeServer(socket -> {});
        server.close();
        assertThat(check(server.port(), 1).reason()).isEqualTo(Reason.REFUSED);
    }
}
