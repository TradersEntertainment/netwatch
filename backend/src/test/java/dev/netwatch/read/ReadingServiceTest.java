package dev.netwatch.read;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.FakeServer;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import dev.netwatch.read.ModbusPoint.RegisterType;
import java.io.IOException;
import java.net.Socket;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class ReadingServiceTest {

    private static final Duration ENOUGH = Duration.ofSeconds(30);

    private final AtomicInteger questions = new AtomicInteger();

    /** İlk beş register okunur. */
    private List<ReadOutcome> read(FakeServer.Behaviour device, Duration limit) throws Exception {
        try (FakeServer server = new FakeServer(device)) {
            CheckTarget target = new CheckTarget(
                    "127.0.0.1", Protocol.MODBUS_TCP, server.port(), 1, null, Duration.ofMillis(200));
            List<ModbusPoint> points = IntStream.range(0, 5)
                    .mapToObj(i -> new ModbusPoint(RegisterType.HOLDING_REGISTER, i, ValueFormat.UINT16, null))
                    .toList();
            return new ReadingService(null, new ModbusReader(), null).readAll(target, points, limit);
        }
    }

    /** Cihaz verilen adreslere cevap vermez. */
    private List<ReadFailure> readSilent(int... silentAddresses) throws Exception {
        FakeServer.Behaviour device = socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                questions.incrementAndGet();
                if (IntStream.of(silentAddresses).anyMatch(address -> address == question[9])) {
                    Thread.sleep(300);
                    return;
                }
                answer(socket, question, 3, 2, 0, 42);
            }
        };
        return read(device, ENOUGH).stream().map(ReadOutcome::failure).toList();
    }

    private static void answer(Socket socket, byte[] question, int... pdu) throws IOException {
        socket.getOutputStream().write(FakeServer.frame(question[0], question[1], question[6], pdu));
    }

    @Test
    void cevapsizKalanTekDegerDigerleriniEtkilemez() throws Exception {
        assertThat(readSilent(2)).containsExactly(null, null, ReadFailure.NO_ANSWER, null, null);
    }

    @Test
    void susanCihazaKalanlarSorulmaz() throws Exception {
        assertThat(readSilent(1, 2, 3, 4))
                .containsExactly(
                        null,
                        ReadFailure.NO_ANSWER,
                        ReadFailure.NO_ANSWER,
                        ReadFailure.NOT_ASKED,
                        ReadFailure.NOT_ASKED);
        assertThat(questions).hasValue(3);
    }

    /** Geçit her soruda kendi süresi kadar bekler, elli değer dakikalar sürerdi. */
    @Test
    void agGecidininArkasindakiCihazSusuncaKalanlarSorulmaz() throws Exception {
        List<ReadOutcome> outcomes = read(
                socket -> {
                    while (true) {
                        byte[] question = FakeServer.readQuestion(socket);
                        questions.incrementAndGet();
                        answer(socket, question, 0x83, 11);
                    }
                },
                ENOUGH);
        assertThat(outcomes.get(1).failure()).isEqualTo(ReadFailure.GATEWAY_TARGET);
        assertThat(outcomes.get(2).failure()).isEqualTo(ReadFailure.NOT_ASKED);
        assertThat(questions).hasValue(2);
    }

    @Test
    void okumaUzarsaKalanlarSorulmaz() throws Exception {
        List<ReadOutcome> outcomes = read(
                socket -> {
                    while (true) {
                        byte[] question = FakeServer.readQuestion(socket);
                        Thread.sleep(100);
                        answer(socket, question, 3, 2, 0, 42);
                    }
                },
                Duration.ofMillis(250));
        assertThat(outcomes.get(0).value()).isEqualTo("42");
        assertThat(outcomes.get(4).failure()).isEqualTo(ReadFailure.NOT_ASKED);
        assertThat(outcomes.get(4).detail()).startsWith("Okuma");
    }
}
