package dev.netwatch.check;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class LinesTest {

    private static final CheckTarget GATEWAY = device(Protocol.MODBUS_TCP, "gecit", 502);

    private final Lines lines = new Lines();
    private final AtomicInteger asked = new AtomicInteger();

    private static CheckTarget device(Protocol protocol, String address, Integer port) {
        return new CheckTarget(address, protocol, port, null, null, Duration.ofMillis(500));
    }

    private static void pause(int ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** Aynı anda başlayan üç kontrol */
    private List<Boolean> talkTogether(Supplier<Boolean> conversation) throws Exception {
        List<CompletableFuture<Boolean>> talks = IntStream.range(0, 3)
                .mapToObj(i -> CompletableFuture.supplyAsync(
                        () -> lines.talk(GATEWAY, conversation, answered -> !answered),
                        task -> new Thread(task).start()))
                .toList();
        CompletableFuture.allOf(talks.toArray(CompletableFuture[]::new)).get(10, TimeUnit.SECONDS);
        return talks.stream().map(CompletableFuture::join).toList();
    }

    @Test
    void tekBaglantiliCihazaHatBosalincaYenidenSorulur() throws Exception {
        AtomicBoolean slot = new AtomicBoolean(true);
        assertThat(talkTogether(() -> {
                    if (!slot.compareAndSet(true, false)) {
                        pause(20);
                        return false; // yer dolu, geri çevrildi
                    }
                    pause(200);
                    slot.set(true);
                    return true;
                }))
                .containsOnly(true);
    }

    @Test
    void arayaGiripBitenKonusmaDaHattiMesgulEder() {
        boolean answered = lines.talk(
                GATEWAY,
                () -> {
                    if (asked.incrementAndGet() > 1) {
                        return true;
                    }
                    CompletableFuture.runAsync(() -> lines.talk(GATEWAY, () -> true, answer -> false))
                            .join(); // yeri kaptı ve bitti
                    return false;
                },
                answer -> !answer);
        assertThat(answered).isTrue();
    }

    @Test
    void susanHattaKimseSiraBeklemez() throws Exception {
        long start = System.nanoTime();
        talkTogether(() -> {
            asked.incrementAndGet();
            pause(400);
            return true;
        });
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofMillis(800));
        assertThat(asked).hasValue(3);
    }

    @Test
    void tekBasinaKonusmaOburleriniBekler() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        AtomicBoolean over = new AtomicBoolean();
        CompletableFuture<Void> other = CompletableFuture.runAsync(() -> lines.talk(
                GATEWAY,
                () -> {
                    started.countDown();
                    pause(300);
                    over.set(true);
                    return true;
                },
                answer -> false));
        assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(lines.alone(GATEWAY, over::get)).isTrue();
        other.get(5, TimeUnit.SECONDS);
    }

    @Test
    void hatBoskenGeriCevrilenYenidenSorulmaz() {
        assertThat(lines.talk(GATEWAY, asked::incrementAndGet, answer -> true)).isEqualTo(1);
    }

    @Test
    void hattiOlmayanlar() {
        assertThat(device(Protocol.PING, "kamera", null).line()).isNull();
        assertThat(device(Protocol.SNMP_V1, "anahtar", 161).line()).isNull();
        assertThat(device(Protocol.TCP, "Sunucu", 80).line()).isEqualTo("sunucu:80");
    }
}
