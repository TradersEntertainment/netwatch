package dev.netwatch.check;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetAddress;
import java.time.Duration;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;

class ReachabilityTest {

    private static final CheckTarget TARGET =
            new CheckTarget("127.0.0.1", Protocol.TCP, 80, null, null, Duration.ofMillis(100));

    private static Reachability with(Pinger pinger, Exception error, Reason reason) {
        Checker checker = new Checker() {
            @Override
            public Set<Protocol> protocols() {
                return Set.of(Protocol.TCP);
            }

            @Override
            public CheckOutcome check(InetAddress host, CheckTarget target) throws Exception {
                if (error != null) {
                    throw error;
                }
                return CheckOutcome.failure(reason, null);
            }
        };
        return new Reachability(List.of(checker), pinger);
    }

    private static Pinger pinger(Boolean replies) {
        return new Pinger() {
            @Override
            Reply ping(InetAddress host, Duration timeout) throws IOException {
                if (replies == null) {
                    throw new IOException("ping yok");
                }
                return new Reply(replies, null, false);
            }
        };
    }

    @Test
    void susanServisteBirDePingAtilir() {
        assertThat(with(pinger(true), null, Reason.TIMEOUT).check(TARGET).pingReplied()).isTrue();
        assertThat(with(pinger(false), null, Reason.TIMEOUT).check(TARGET).pingReplied()).isFalse();
        // Güvenlik duvarı isteği geri çevirince Java bunu "yol yok" diye bildirir
        assertThat(with(pinger(true), null, Reason.NO_ROUTE).check(TARGET).pingReplied()).isTrue();
    }

    @Test
    void sebepZatenBelliysePingAtilmaz() {
        assertThat(with(pinger(true), null, Reason.REFUSED).check(TARGET).pingReplied()).isNull();
    }

    @Test
    void pingKomutuYoksaSebepYineSoylenir() {
        CheckOutcome outcome = with(pinger(null), null, Reason.TIMEOUT).check(TARGET);
        assertThat(outcome.reason()).isEqualTo(Reason.TIMEOUT);
        assertThat(outcome.pingReplied()).isNull();
    }

    @Test
    void beklenmeyenHataCihazaYazilmaz() {
        CheckOutcome outcome = with(pinger(true), new IOException("yetki yok"), null).check(TARGET);
        assertThat(outcome.reason()).isEqualTo(Reason.CHECK_FAILED);
    }

    @Test
    void bulunamayanAd() {
        // .invalid hiçbir zaman gerçek bir ad olamaz (RFC 2606)
        CheckTarget target =
                new CheckTarget("cihaz.invalid", Protocol.TCP, 80, null, null, Duration.ofMillis(100));
        assertThat(with(pinger(true), null, Reason.TIMEOUT).check(target).reason())
                .isEqualTo(Reason.NAME_NOT_FOUND);
    }
}
