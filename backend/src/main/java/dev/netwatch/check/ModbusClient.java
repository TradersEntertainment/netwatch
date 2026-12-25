package dev.netwatch.check;

import com.ghgande.j2mod.modbus.ModbusIOException;
import com.ghgande.j2mod.modbus.io.AbstractModbusTransport;
import com.ghgande.j2mod.modbus.msg.ExceptionResponse;
import com.ghgande.j2mod.modbus.msg.ModbusRequest;
import com.ghgande.j2mod.modbus.msg.ModbusResponse;
import com.ghgande.j2mod.modbus.net.TCPMasterConnection;
import java.io.IOException;
import java.net.InetAddress;
import java.util.concurrent.ThreadLocalRandom;
import java.util.regex.Pattern;

/**
 * Modbus TCP cihazına soru sorar, cevabın o soruya ait olduğuna bakar. Art arda sorular aynı
 * bağlantıdan gider: birçok cihaz aynı anda yalnızca birkaç bağlantı kabul eder.
 */
public final class ModbusClient implements AutoCloseable {

    /**
     * @param response cihazın cevabı, "yapamam" da bir cevaptır. Cevap yoksa null
     * @param failure  cevap neden gelmedi, geldiyse null
     */
    public record Answer(ModbusResponse response, double latencyMs, CheckOutcome failure) {

        private static Answer failed(CheckOutcome failure) {
            return new Answer(null, 0, failure);
        }
    }

    // j2mod gelen cevabı çözemeyince bu metinlerden birini yazar.
    private static final Pattern UNREADABLE_ANSWER =
            Pattern.compile("failed to read - (.*out of bounds.*|Invalid .*|null|-?\\d+)$");

    /** Tek bağlantı kabul eden cihaz, kapanan bağlantıyı ancak bu kadar sonra bırakmış olur. */
    private static final int RELEASE_WAIT_MS = 300;

    private final InetAddress host;
    private final CheckTarget target;
    private TCPMasterConnection connection;

    public ModbusClient(InetAddress host, CheckTarget target) {
        this.host = host;
        this.target = target;
    }

    public Answer ask(ModbusRequest request) throws Exception {
        boolean reused = connection != null;
        Answer answer = askOnce(request);
        if (reused && turnedAway(answer)) {
            answer = askOnce(request); // bazı cihazlar her cevaptan sonra bağlantıyı kapatır
        }
        if (turnedAway(answer)) {
            Thread.sleep(RELEASE_WAIT_MS);
            answer = askOnce(request);
        }
        return answer;
    }

    private static boolean turnedAway(Answer answer) {
        return answer.failure() != null && answer.failure().turnedAway();
    }

    private Answer askOnce(ModbusRequest request) throws Exception {
        if (connection == null) {
            TCPMasterConnection opened = new TCPMasterConnection(host);
            opened.setPort(target.port());
            opened.setTimeout(target.timeoutMs());
            try {
                opened.connect();
            } catch (IOException e) {
                return Answer.failed(TcpChecker.connectFailure(e));
            }
            connection = opened;
        }
        Answer answer = ask(connection.getModbusTransport(), target.unitId(), request);
        if (answer.failure() != null) {
            close(); // geç kalan cevap sonraki sorunun cevabıyla karışmasın
        }
        return answer;
    }

    @Override
    public void close() {
        if (connection != null) {
            connection.close();
            connection = null;
        }
    }

    private static Answer ask(AbstractModbusTransport transport, int unitId, ModbusRequest request) {
        request.setUnitID(unitId);
        request.setTransactionID(ThreadLocalRandom.current().nextInt(1, 0x10000));

        long start = System.nanoTime();
        ModbusResponse response;
        try {
            transport.writeRequest(request);
            response = transport.readResponse();
        } catch (ModbusIOException e) {
            return Answer.failed(CheckOutcome.failure(readFailure(e.getMessage()), null));
        }
        double latencyMs = TcpChecker.millisSince(start);

        // Modbus, işlem ve birim numarasının cevapta aynen dönmesini ister.
        if (response.getProtocolID() != 0
                || response.getTransactionID() != request.getTransactionID()
                || response.getUnitID() != unitId
                || !(response instanceof ExceptionResponse)
                        && response.getFunctionCode() != request.getFunctionCode()) {
            return Answer.failed(CheckOutcome.failure(Reason.PROTOCOL_ERROR, "Cevap sorulan soruya ait değil"));
        }
        return new Answer(response, latencyMs, null);
    }

    /**
     * j2mod bütün okuma hatalarını tek türden fırlatır, hangisi olduğu yalnızca metninden anlaşılır.
     * Kopan bağlantının metnini işletim sistemi yazar, Windows'ta ekran diline göre değişir. Bu yüzden
     * o metin aranmaz: susma ve çözülemeyen cevap tanınır, geri kalanı kopan bağlantıdır.
     */
    static Reason readFailure(String message) {
        String text = String.valueOf(message);
        if (text.contains("timeout")) {
            return Reason.NO_RESPONSE;
        }
        return UNREADABLE_ANSWER.matcher(text).find() ? Reason.PROTOCOL_ERROR : Reason.CONNECTION_CLOSED;
    }
}
