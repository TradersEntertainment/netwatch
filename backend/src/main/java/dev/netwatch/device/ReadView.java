package dev.netwatch.device;

import dev.netwatch.read.ReadOutcome;
import dev.netwatch.read.ReadingService.Reading;
import java.time.Instant;

/**
 * Okuma testinin ekrana giden hâli.
 *
 * @param read     cihazdan gelen değer. Erişim tamam değilse null
 * @param computed çarpan ve ekleme uygulanmış sayı. İkisi de yazılmadıysa ya da gelen değer sayı
 *                 değilse null
 */
public record ReadView(ResultView access, ReadOutcome read, String computed) {

    static ReadView of(Reading reading, Conversion conversion, Instant now) {
        ReadOutcome read = reading.value();
        boolean compute = read != null && read.failure() == null && conversion.changes();
        return new ReadView(
                ResultView.of(reading.access(), now), read, compute ? conversion.apply(read) : null);
    }
}
