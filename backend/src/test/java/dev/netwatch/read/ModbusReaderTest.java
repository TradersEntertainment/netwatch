package dev.netwatch.read;

import static dev.netwatch.FakeServer.frame;
import static dev.netwatch.FakeServer.modbus;
import static dev.netwatch.FakeServer.readQuestion;
import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.FakeServer;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import dev.netwatch.check.Reason;
import dev.netwatch.read.ModbusPoint.RegisterType;
import java.time.Duration;
import java.util.HexFormat;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ModbusReaderTest {

    private static final ModbusPoint HOLDING_0 =
            new ModbusPoint(RegisterType.HOLDING_REGISTER, 0, ValueFormat.UINT16, null);

    private static CheckTarget target(int port) {
        return new CheckTarget("127.0.0.1", Protocol.MODBUS_TCP, port, 7, null, Duration.ofMillis(300));
    }

    private static ReadOutcome read(int port, ModbusPoint point) throws Exception {
        CheckTarget device = target(port);
        try (ValueReader.Session session = new ModbusReader().open(device)) {
            return session.read(point);
        }
    }

    private static ReadOutcome readFrom(FakeServer.Behaviour behaviour, ModbusPoint point) throws Exception {
        try (FakeServer server = new FakeServer(behaviour)) {
            return read(server.port(), point);
        }
    }

    /** Cihazın "register'larda şu baytlar var" cevabı */
    private static FakeServer.Behaviour registers(int function, String hex) {
        byte[] data = HexFormat.of().parseHex(hex);
        int[] pdu = new int[2 + data.length];
        pdu[0] = function;
        pdu[1] = data.length;
        for (int i = 0; i < data.length; i++) {
            pdu[2 + i] = data[i];
        }
        return modbus(pdu);
    }

    @ParameterizedTest
    @CsvSource({
        "UINT16,  FFFE,     65534,      FFFE",
        "INT16,   FFFE,     -2,         FFFE",
        "UINT32,  FFFFFFFE, 4294967294, FFFF FFFE",
        "INT32,   FFFFFFFE, -2,         FFFF FFFE",
        "UINT32,  00010000, 65536,      0001 0000",
        "FLOAT32, 43668000, 230.5,      4366 8000",
        "FLOAT32, 7FC00000, NaN,        7FC0 0000",
    })
    void baytlarSecilenTipeGoreSayiOlur(ValueFormat format, String hex, String value, String raw) throws Exception {
        ReadOutcome outcome =
                readFrom(registers(4, hex), new ModbusPoint(RegisterType.INPUT_REGISTER, 10, format, null));
        assertThat(outcome.failure()).isNull();
        assertThat(outcome.value()).isEqualTo(value);
        assertThat(outcome.type()).isEqualTo(format.name());
        assertThat(outcome.raw()).isEqualTo(raw);
        assertThat(outcome.latencyMs()).isPositive();
    }

    /** Aynı sayı dört cihazdan dört sırayla gelir, hepsi aynı okunur. Ham değer geldiği gibi kalır. */
    @ParameterizedTest
    @CsvSource({
        "ABCD, FLOAT32, 43668000, 230.5,      4366 8000",
        "CDAB, FLOAT32, 80004366, 230.5,      8000 4366",
        "BADC, FLOAT32, 66430080, 230.5,      6643 0080",
        "DCBA, FLOAT32, 00806643, 230.5,      0080 6643",
        "ABCD, UINT32,  F0010203, 4026597891, F001 0203",
        "CDAB, UINT32,  0203F001, 4026597891, 0203 F001",
        "BADC, UINT32,  01F00302, 4026597891, 01F0 0302",
        "DCBA, UINT32,  030201F0, 4026597891, 0302 01F0",
        "ABCD, INT32,   F0010203, -268369405, F001 0203",
        "CDAB, INT32,   0203F001, -268369405, 0203 F001",
        "BADC, INT32,   01F00302, -268369405, 01F0 0302",
        "DCBA, INT32,   030201F0, -268369405, 0302 01F0",
    })
    void register32BitteSecilenSiraylaOkunur(
            RegisterOrder order, ValueFormat format, String hex, String value, String raw) throws Exception {
        ReadOutcome outcome =
                readFrom(registers(3, hex), new ModbusPoint(RegisterType.HOLDING_REGISTER, 0, format, order));
        assertThat(outcome.value()).isEqualTo(value);
        assertThat(outcome.raw()).isEqualTo(raw);
    }

    @Test
    void siraYalnizcaIkiRegisterlikDegerdeVardir() throws Exception {
        assertThat(new ModbusPoint(RegisterType.INPUT_REGISTER, 0, ValueFormat.FLOAT32, null).order())
                .isEqualTo(RegisterOrder.ABCD);
        assertThat(new ModbusPoint(RegisterType.COIL, 0, ValueFormat.FLOAT32, RegisterOrder.DCBA).order())
                .isNull();
        ModbusPoint single =
                new ModbusPoint(RegisterType.HOLDING_REGISTER, 0, ValueFormat.UINT16, RegisterOrder.DCBA);
        assertThat(single).isEqualTo(HOLDING_0);
        assertThat(readFrom(registers(3, "0102"), single).value()).isEqualTo("258");
    }

    @ParameterizedTest
    @CsvSource({"COIL, 1, 1, 1", "COIL, 1, 0, 0", "DISCRETE_INPUT, 2, 1, 1", "DISCRETE_INPUT, 2, 0, 0"})
    void bitOkunur(RegisterType type, int function, int bit, String value) throws Exception {
        ReadOutcome outcome = readFrom(modbus(function, 1, bit), new ModbusPoint(type, 3, null, null));
        assertThat(outcome.value()).isEqualTo(value);
        assertThat(outcome.type()).isEqualTo("BIT");
    }

    /** Cihaza giden soru: yalnızca okuma komutu, doğru Slave ID, doğru adres, doğru uzunluk. */
    @ParameterizedTest
    @CsvSource({
        "COIL,             UINT16,  1, 1",
        "DISCRETE_INPUT,   UINT16,  2, 1",
        "HOLDING_REGISTER, UINT16,  3, 1",
        "HOLDING_REGISTER, FLOAT32, 3, 2",
        "INPUT_REGISTER,   INT32,   4, 2",
    })
    void soruDogruYereSorulur(RegisterType type, ValueFormat format, int function, int count) throws Exception {
        AtomicReference<byte[]> asked = new AtomicReference<>();
        readFrom(socket -> asked.set(readQuestion(socket)), new ModbusPoint(type, 0xABCD, format, null));
        assertThat(asked.get()).endsWith(7, function, 0xAB, 0xCD, 0, count);
    }

    @ParameterizedTest
    @CsvSource({
        "1,  UNSUPPORTED_TYPE",
        "2,  NO_SUCH_POINT",
        "3,  REJECTED",
        "4,  DEVICE_ERROR",
        "5,  BUSY",
        "6,  BUSY",
        "10, GATEWAY_TARGET",
        "11, GATEWAY_TARGET",
    })
    void hataKoduSebebeCevrilir(int code, ReadFailure failure) throws Exception {
        ReadOutcome outcome = readFrom(modbus(0x83, code), HOLDING_0);
        assertThat(outcome.value()).isNull();
        assertThat(outcome.failure()).isEqualTo(failure);
        assertThat(outcome.detail()).isEqualTo("Modbus hata kodu " + code);
        assertThat(outcome.latencyMs()).isPositive();
    }

    /** Bağlantı kurulamadıysa register adresi suçlanmaz, soru sorulmamıştır. */
    @ParameterizedTest
    @CsvSource({
        "NO_RESPONSE,       NO_ANSWER",
        "TIMEOUT,           CONNECTION_LOST",
        "REFUSED,           CONNECTION_LOST",
        "CONNECTION_CLOSED, CONNECTION_LOST",
        "PROTOCOL_ERROR,    PROTOCOL_ERROR",
    })
    void cevapGelmemesiSebebeCevrilir(Reason reason, ReadFailure failure) {
        assertThat(ModbusReader.meaning(reason)).isEqualTo(failure);
    }

    @Test
    void istenendenKisaCevapDegerSayilmaz() throws Exception {
        ReadOutcome outcome = readFrom(
                registers(3, "4366"), new ModbusPoint(RegisterType.HOLDING_REGISTER, 0, ValueFormat.FLOAT32, null));
        assertThat(outcome.value()).isNull();
        assertThat(outcome.failure()).isEqualTo(ReadFailure.PROTOCOL_ERROR);
        assertThat(outcome.detail()).isEqualTo("4 bayt istendi, 2 bayt geldi");
    }

    @Test
    void baskaKomutunCevabiDegerSayilmaz() throws Exception {
        assertThat(readFrom(modbus(4, 2, 0, 42), HOLDING_0).failure()).isEqualTo(ReadFailure.PROTOCOL_ERROR);
    }

    @Test
    void baskaBiriminCevabiDegerSayilmaz() throws Exception {
        ReadOutcome outcome = readFrom(
                socket -> {
                    byte[] question = readQuestion(socket);
                    socket.getOutputStream().write(frame(question[0], question[1], 8, 3, 2, 0, 42));
                },
                HOLDING_0);
        assertThat(outcome.failure()).isEqualTo(ReadFailure.PROTOCOL_ERROR);
    }

    private static int answerAll(boolean hangUp, AtomicInteger connections) throws Exception {
        FakeServer.Behaviour device = socket -> {
            connections.incrementAndGet();
            do {
                byte[] question = readQuestion(socket);
                socket.getOutputStream().write(frame(question[0], question[1], question[6], 3, 2, 0, question[9]));
            } while (!hangUp);
        };
        int read = 0;
        try (FakeServer server = new FakeServer(device);
                ValueReader.Session session = new ModbusReader().open(target(server.port()))) {
            for (int address = 1; address <= 3; address++) {
                ReadOutcome outcome =
                        session.read(new ModbusPoint(RegisterType.HOLDING_REGISTER, address, ValueFormat.UINT16, null));
                assertThat(outcome.value()).isEqualTo(String.valueOf(address));
                read++;
            }
        }
        return read;
    }

    @Test
    void artArdaSorularAyniBaglantidanGider() throws Exception {
        AtomicInteger connections = new AtomicInteger();
        assertThat(answerAll(false, connections)).isEqualTo(3);
        assertThat(connections).hasValue(1);
    }

    @Test
    void herCevaptanSonraKapatanCihazdanDaOkunur() throws Exception {
        AtomicInteger connections = new AtomicInteger();
        assertThat(answerAll(true, connections)).isEqualTo(3);
        assertThat(connections).hasValue(3);
    }

    /** Tek bağlantı kabul eden cihaz, erişim kontrolünün kapattığı bağlantıyı hemen bırakmayabilir. */
    @Test
    void ilkBaglantiyiGeriCevirenCihazaBirazSonraYineSorulur() throws Exception {
        AtomicInteger connections = new AtomicInteger();
        ReadOutcome outcome = readFrom(
                socket -> {
                    if (connections.incrementAndGet() > 1) {
                        modbus(3, 2, 0, 42).handle(socket);
                    }
                },
                HOLDING_0);
        assertThat(outcome.value()).isEqualTo("42");
        assertThat(connections).hasValue(2);
    }

    @Test
    void susanVeKapatanCihaz() throws Exception {
        assertThat(readFrom(socket -> Thread.sleep(1000), HOLDING_0).failure()).isEqualTo(ReadFailure.NO_ANSWER);
        assertThat(readFrom(socket -> readQuestion(socket), HOLDING_0).failure())
                .isEqualTo(ReadFailure.CONNECTION_LOST);
    }
}
