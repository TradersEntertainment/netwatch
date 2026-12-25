package dev.netwatch.check;

import com.ghgande.j2mod.modbus.msg.ExceptionResponse;
import com.ghgande.j2mod.modbus.msg.ReadMultipleRegistersRequest;
import java.net.InetAddress;
import java.util.Set;
import org.springframework.stereotype.Component;

/**
 * Port açık olması cihazın Modbus konuştuğunu göstermez. Bu yüzden zararsız bir soru sorulur:
 * "0 numaralı register'da ne var?" Değerin kendisiyle ilgilenilmez. "Öyle bir register yok"
 * cevabı da cihazın Modbus konuştuğunu kanıtlar.
 */
@Component
class ModbusChecker implements Checker {

    // Modbus standardındaki hata kodları
    private static final int DEVICE_FAILURE = 4;
    private static final int GATEWAY_PATH_UNAVAILABLE = 10;
    private static final int GATEWAY_TARGET_SILENT = 11;

    @Override
    public Set<Protocol> protocols() {
        return Set.of(Protocol.MODBUS_TCP);
    }

    @Override
    public CheckOutcome check(InetAddress host, CheckTarget target) throws Exception {
        ModbusClient.Answer answer;
        try (ModbusClient client = new ModbusClient(host, target)) {
            answer = client.ask(new ReadMultipleRegistersRequest(0, 1));
        }
        if (answer.failure() != null) {
            return answer.failure();
        }
        if (answer.response() instanceof ExceptionResponse exception) {
            int code = exception.getExceptionCode();
            String detail = "Modbus hata kodu " + code;
            switch (code) {
                case DEVICE_FAILURE:
                    return CheckOutcome.failure(Reason.DEVICE_ERROR, detail);
                case GATEWAY_PATH_UNAVAILABLE, GATEWAY_TARGET_SILENT:
                    return CheckOutcome.failure(Reason.GATEWAY_TARGET, detail);
                default: // "böyle bir register yok" ya da "meşgulüm" diyen cihaz ayaktadır
            }
        }
        return CheckOutcome.success(answer.latencyMs());
    }
}
