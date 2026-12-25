package dev.netwatch.check;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetAddress;
import java.time.Duration;
import org.junit.jupiter.api.Test;

class PingerTest {

    @Test
    void kendineCevapVerir() throws Exception {
        Pinger.Reply reply = new Pinger().ping(InetAddress.getByName("127.0.0.1"), Duration.ofSeconds(1));
        assertThat(reply.replied()).isTrue();
        assertThat(reply.latencyMs()).isNotNull();
    }

    @Test
    void linuxCiktisi() {
        assertThat(Pinger.parse(0, "64 bytes from 10.0.0.1: icmp_seq=1 ttl=64 time=0.045 ms").latencyMs())
                .isEqualTo(0.045);
        Pinger.Reply reply = Pinger.parse(1, "From 10.0.0.2 icmp_seq=1 Destination Host Unreachable");
        assertThat(reply.replied()).isFalse();
        assertThat(reply.noRoute()).isTrue();
    }

    @Test
    void windowsCiktisi() {
        assertThat(Pinger.parse(0, "Reply from 10.0.0.1: bytes=32 time=12ms TTL=64").latencyMs())
                .isEqualTo(12.0);
        assertThat(Pinger.parse(0, "10.0.0.1 cevabi: bayt=32 süre<1ms TTL=64").latencyMs())
                .isEqualTo(1.0);
        // Windows burada da 0 ile çıkar
        assertThat(Pinger.parse(0, "Reply from 10.0.0.2: Destination host unreachable.").replied())
                .isFalse();
        assertThat(Pinger.parse(1, "Request timed out.").noRoute()).isFalse();
    }

    @Test
    void herSistemdeDogruKomut() {
        Duration timeout = Duration.ofMillis(1500);
        assertThat(Pinger.command("windows 11", "10.0.0.1", timeout))
                .containsExactly("ping", "-n", "1", "-w", "1500", "10.0.0.1");
        assertThat(Pinger.command("mac os x", "10.0.0.1", timeout))
                .containsExactly("ping", "-c", "1", "-W", "1500", "10.0.0.1");
        assertThat(Pinger.command("linux", "10.0.0.1", timeout))
                .containsExactly("ping", "-c", "1", "-W", "2", "10.0.0.1");
    }
}
