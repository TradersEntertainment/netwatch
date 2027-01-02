package dev.netwatch.account;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import org.springframework.stereotype.Component;

/** Şifre deneyerek bulunmasın: art arda 5 yanlıştan sonra giriş 30 saniye kapanır. */
@Component
class LoginGuard {

    static final int LIMIT = 5;
    static final Duration WAIT = Duration.ofSeconds(30);

    private final Clock clock;
    private int failures;
    private Instant closedUntil = Instant.EPOCH;

    LoginGuard() {
        this(Clock.systemUTC());
    }

    LoginGuard(Clock clock) {
        this.clock = clock;
    }

    synchronized boolean closed() {
        return clock.instant().isBefore(closedUntil);
    }

    synchronized void failed() {
        if (++failures >= LIMIT) {
            failures = 0;
            closedUntil = clock.instant().plus(WAIT);
        }
    }

    synchronized void reset() {
        failures = 0;
        closedUntil = Instant.EPOCH;
    }
}
