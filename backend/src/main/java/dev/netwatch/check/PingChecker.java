package dev.netwatch.check;

import java.net.InetAddress;
import java.util.Set;
import org.springframework.stereotype.Component;

/** Cihaz ağda mı? Hangi programların çalıştığına bakmaz. */
@Component
class PingChecker implements Checker {

    private final Pinger pinger;

    PingChecker(Pinger pinger) {
        this.pinger = pinger;
    }

    @Override
    public Set<Protocol> protocols() {
        return Set.of(Protocol.PING);
    }

    @Override
    public CheckOutcome check(InetAddress host, CheckTarget target) throws Exception {
        Pinger.Reply reply = pinger.ping(host, target.timeout());
        if (reply.replied()) {
            return CheckOutcome.success(reply.latencyMs());
        }
        return CheckOutcome.failure(reply.noRoute() ? Reason.NO_ROUTE : Reason.TIMEOUT, null);
    }
}
