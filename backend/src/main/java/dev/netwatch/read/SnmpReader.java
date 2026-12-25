package dev.netwatch.read;

import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Reason;
import dev.netwatch.check.SnmpClient;
import java.io.IOException;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import org.snmp4j.PDU;
import org.snmp4j.smi.OID;
import org.snmp4j.smi.OctetString;
import org.snmp4j.smi.TimeTicks;
import org.snmp4j.smi.Variable;
import org.snmp4j.smi.VariableBinding;
import org.springframework.stereotype.Component;

/** SNMP v1 ve v2c'den OID okur. */
@Component
class SnmpReader implements ValueReader {

    private final SnmpClient client;

    SnmpReader(SnmpClient client) {
        this.client = client;
    }

    @Override
    public Session open(CheckTarget device) throws IOException {
        InetAddress host = InetAddress.getByName(device.address());
        return point -> read(host, device, new OID(((SnmpPoint) point).oid()));
    }

    private ReadOutcome read(InetAddress host, CheckTarget device, OID oid) throws IOException {
        SnmpClient.Answer answer = client.ask(host, device, oid);
        if (answer.failure() != null) {
            // UDP'de bağlantı yoktur, TIMEOUT sorunun cevapsız kaldığını gösterir
            ReadFailure failure = answer.failure().reason() == Reason.TIMEOUT
                    ? ReadFailure.NO_ANSWER
                    : ReadFailure.CONNECTION_LOST;
            return ReadOutcome.failure(failure, null, answer.failure().detail());
        }
        PDU response = answer.response();
        double latencyMs = answer.latencyMs();
        if (response.getErrorStatus() != PDU.noError) {
            String detail = "SNMP hatası: " + response.getErrorStatusText();
            return ReadOutcome.failure(meaning(response.getErrorStatus()), latencyMs, detail);
        }
        if (response.size() != 1 || !oid.equals(response.get(0).getOid())) {
            return ReadOutcome.failure(ReadFailure.PROTOCOL_ERROR, latencyMs, "Cevap sorulan OID'ye ait değil");
        }
        VariableBinding answered = response.get(0);
        if (answered.isException()) {
            return ReadOutcome.failure(ReadFailure.NO_SUCH_POINT, latencyMs, answered.toValueString());
        }
        Variable value = answered.getVariable();
        return ReadOutcome.success(text(value), value.getSyntaxString(), null, latencyMs);
    }

    private static ReadFailure meaning(int status) {
        return switch (status) {
            case PDU.noSuchName -> ReadFailure.NO_SUCH_POINT;
            case PDU.noAccess, PDU.authorizationError -> ReadFailure.REJECTED;
            default -> ReadFailure.DEVICE_ERROR;
        };
    }

    static String text(Variable value) {
        if (value instanceof TimeTicks time) {
            return duration(time.toMilliseconds() / 1000);
        }
        return value instanceof OctetString bytes ? text(bytes) : value.toString();
    }

    /** SNMP yazıyı da, MAC adresi gibi ham baytları da aynı türde yollar. Yazı değilse onaltılık göster. */
    private static String text(OctetString bytes) {
        try {
            String text = StandardCharsets.UTF_8
                    .newDecoder()
                    .decode(ByteBuffer.wrap(bytes.getValue()))
                    .toString();
            // Windows gibi bazı cihazlar yazının sonuna bir sıfır baytı ekler
            if (text.length() > 1 && text.endsWith("\0")) {
                text = text.substring(0, text.length() - 1);
            }
            boolean readable =
                    text.chars().allMatch(c -> !Character.isISOControl(c) || c == '\n' || c == '\r' || c == '\t');
            return readable ? text : bytes.toHexString();
        } catch (CharacterCodingException e) {
            return bytes.toHexString();
        }
    }

    private static String duration(long seconds) {
        String clock = "%02d:%02d:%02d".formatted(seconds / 3600 % 24, seconds / 60 % 60, seconds % 60);
        long days = seconds / 86_400;
        return days > 0 ? days + " gün " + clock : clock;
    }
}
