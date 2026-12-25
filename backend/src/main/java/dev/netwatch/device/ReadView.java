package dev.netwatch.device;

import dev.netwatch.read.ReadOutcome;
import dev.netwatch.read.ReadingService.Reading;
import java.time.Instant;

/** Okuma testinin ekrana giden hâli. Erişim tamam değilse read boştur. */
public record ReadView(ResultView access, ReadOutcome read) {

    static ReadView of(Reading reading, Instant now) {
        return new ReadView(ResultView.of(reading.access(), now), reading.value());
    }
}
