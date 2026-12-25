package dev.netwatch.check;

import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Bir cihaz IP, port ve protokolüne göre erişilebilir mi, değilse neden? */
@Service
public class Reachability {

    private static final Logger log = LoggerFactory.getLogger(Reachability.class);
    private static final Duration FOLLOW_UP_TIMEOUT = Duration.ofSeconds(1);

    private final Map<Protocol, Checker> checkers = new EnumMap<>(Protocol.class);
    private final Pinger pinger;

    Reachability(List<Checker> checkers, Pinger pinger) {
        checkers.forEach(checker -> checker.protocols().forEach(protocol -> this.checkers.put(protocol, checker)));
        this.pinger = pinger;
    }

    public CheckOutcome check(CheckTarget target) {
        InetAddress host;
        try {
            host = InetAddress.getByName(target.address());
        } catch (UnknownHostException e) {
            return CheckOutcome.failure(Reason.NAME_NOT_FOUND, null);
        }
        try {
            CheckOutcome outcome = checkers.get(target.protocol()).check(host, target);
            return needsPing(target, outcome.reason()) ? outcome.withPing(pingReplied(host)) : outcome;
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("Kontrol yapılamadı: {} {}", target.protocol(), target.address(), e);
            return CheckOutcome.failure(Reason.CHECK_FAILED, e.getClass().getSimpleName());
        }
    }

    /**
     * "Cevap yok" ve "yol yok" iki anlama gelir: cihazın kendisi ağda değildir ya da bir güvenlik
     * duvarı yalnızca o portu kesiyordur. İkisini ayırmanın en kolay yolu bir de ping atmak.
     */
    private static boolean needsPing(CheckTarget target, Reason reason) {
        return target.protocol() != Protocol.PING && (reason == Reason.TIMEOUT || reason == Reason.NO_ROUTE);
    }

    private Boolean pingReplied(InetAddress host) throws InterruptedException {
        try {
            return pinger.ping(host, FOLLOW_UP_TIMEOUT).replied();
        } catch (IOException e) {
            log.warn("Ping komutu çalıştırılamadı: {}", e.getMessage());
            return null;
        }
    }
}
