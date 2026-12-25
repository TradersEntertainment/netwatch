package dev.netwatch.check;

import java.io.IOException;
import java.net.InetAddress;
import java.util.Set;
import org.snmp4j.mp.SnmpConstants;
import org.springframework.stereotype.Component;

/** SNMP v1 ve v2c: "Ne zamandır açıksın?" (sysUpTime) diye sorar. Gelen her cevap yeterlidir. */
@Component
class SnmpChecker implements Checker {

    private final SnmpClient client;

    SnmpChecker(SnmpClient client) {
        this.client = client;
    }

    @Override
    public Set<Protocol> protocols() {
        return Set.of(Protocol.SNMP_V1, Protocol.SNMP_V2C);
    }

    @Override
    public CheckOutcome check(InetAddress host, CheckTarget target) throws IOException {
        SnmpClient.Answer answer = client.ask(host, target, SnmpConstants.sysUpTime);
        return answer.failure() != null ? answer.failure() : CheckOutcome.success(answer.latencyMs());
    }
}
