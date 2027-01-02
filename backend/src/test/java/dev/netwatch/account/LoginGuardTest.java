package dev.netwatch.account;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

class LoginGuardTest {

    /** Elle ilerletilen saat */
    private static class Hand extends Clock {
        private Instant now = Instant.parse("2027-01-02T12:00:00Z");

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }

    private final Hand hand = new Hand();
    private final LoginGuard guard = new LoginGuard(hand);

    private void fail(int times) {
        for (int i = 0; i < times; i++) {
            guard.failed();
        }
    }

    @Test
    void besinciYanlistaKapanirSuresiDoluncaAcilir() {
        fail(4);
        assertThat(guard.closed()).isFalse();
        fail(1);
        assertThat(guard.closed()).isTrue();
        hand.now = hand.now.plusSeconds(29);
        assertThat(guard.closed()).isTrue();
        hand.now = hand.now.plusSeconds(1);
        assertThat(guard.closed()).isFalse();
        fail(4); // sayaç baştan başlar
        assertThat(guard.closed()).isFalse();
        fail(1);
        assertThat(guard.closed()).isTrue();
    }

    @Test
    void dogruGirisSayaciSifirlar() {
        fail(4);
        guard.reset();
        fail(4);
        assertThat(guard.closed()).isFalse();
    }
}
