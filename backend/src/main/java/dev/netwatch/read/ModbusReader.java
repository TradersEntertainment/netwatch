package dev.netwatch.read;

import com.ghgande.j2mod.modbus.msg.ExceptionResponse;
import com.ghgande.j2mod.modbus.msg.ModbusRequest;
import com.ghgande.j2mod.modbus.msg.ModbusResponse;
import com.ghgande.j2mod.modbus.msg.ReadCoilsRequest;
import com.ghgande.j2mod.modbus.msg.ReadInputDiscretesRequest;
import com.ghgande.j2mod.modbus.msg.ReadInputRegistersRequest;
import com.ghgande.j2mod.modbus.msg.ReadMultipleRegistersRequest;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.ModbusClient;
import dev.netwatch.check.Reason;
import dev.netwatch.read.ModbusPoint.RegisterType;
import java.io.IOException;
import java.net.InetAddress;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import org.springframework.stereotype.Component;

/** Modbus TCP'den bir register ya da bit okur. Yalnızca okuma komutları (1, 2, 3, 4) kullanılır. */
@Component
class ModbusReader implements ValueReader {

    private static final HexFormat HEX = HexFormat.of().withUpperCase();

    @Override
    public Session open(CheckTarget device) throws IOException {
        ModbusClient client = new ModbusClient(InetAddress.getByName(device.address()), device);
        return new Session() {
            @Override
            public ReadOutcome read(ReadPoint point) throws Exception {
                return ModbusReader.read(client, (ModbusPoint) point);
            }

            @Override
            public void close() {
                client.close();
            }
        };
    }

    private static ReadOutcome read(ModbusClient client, ModbusPoint point) throws Exception {
        ModbusClient.Answer answer = client.ask(question(point));
        if (answer.failure() != null) {
            return ReadOutcome.failure(meaning(answer.failure().reason()), null, answer.failure().detail());
        }
        if (answer.response() instanceof ExceptionResponse refusal) {
            int code = refusal.getExceptionCode();
            return ReadOutcome.failure(meaning(code), answer.latencyMs(), "Modbus hata kodu " + code);
        }
        return value(point, data(answer.response()), answer.latencyMs());
    }

    private static ModbusRequest question(ModbusPoint point) {
        int address = point.address();
        return switch (point.type()) {
            case COIL -> new ReadCoilsRequest(address, 1);
            case DISCRETE_INPUT -> new ReadInputDiscretesRequest(address, 1);
            case HOLDING_REGISTER -> new ReadMultipleRegistersRequest(address, point.format().registers());
            case INPUT_REGISTER -> new ReadInputRegistersRequest(address, point.format().registers());
        };
    }

    /** Okuma cevapları aynı biçimdedir: önce kaç bayt geldiği, sonra baytların kendisi. */
    private static byte[] data(ModbusResponse response) {
        byte[] message = response.getMessage();
        return Arrays.copyOfRange(message, 1, message.length);
    }

    private static ReadOutcome value(ModbusPoint point, byte[] data, double latencyMs) {
        boolean bit = point.type() == RegisterType.COIL || point.type() == RegisterType.DISCRETE_INPUT;
        int expected = bit ? 1 : 2 * point.format().registers();
        if (data.length != expected) {
            String detail = expected + " bayt istendi, " + data.length + " bayt geldi";
            return ReadOutcome.failure(ReadFailure.PROTOCOL_ERROR, latencyMs, detail);
        }
        if (bit) {
            return ReadOutcome.success(String.valueOf(data[0] & 1), "BIT", null, latencyMs);
        }
        return ReadOutcome.success(point.format().decode(data), point.format().name(), hex(data), latencyMs);
    }

    /** Register register: "4366 A746" */
    private static String hex(byte[] data) {
        return IntStream.range(0, data.length / 2)
                .mapToObj(i -> HEX.formatHex(data, 2 * i, 2 * i + 2))
                .collect(Collectors.joining(" "));
    }

    /** Cevap gelmediyse. Burada TIMEOUT, bağlantı kurulamadı demektir: soru hiç sorulmamıştır. */
    static ReadFailure meaning(Reason reason) {
        return switch (reason) {
            case NO_RESPONSE -> ReadFailure.NO_ANSWER;
            case PROTOCOL_ERROR -> ReadFailure.PROTOCOL_ERROR;
            default -> ReadFailure.CONNECTION_LOST;
        };
    }

    /** Modbus standardındaki hata kodları */
    private static ReadFailure meaning(int code) {
        return switch (code) {
            case 1 -> ReadFailure.UNSUPPORTED_TYPE;
            case 2 -> ReadFailure.NO_SUCH_POINT;
            case 5, 6 -> ReadFailure.BUSY;
            case 4, 8 -> ReadFailure.DEVICE_ERROR;
            case 10, 11 -> ReadFailure.GATEWAY_TARGET;
            default -> ReadFailure.REJECTED;
        };
    }
}
