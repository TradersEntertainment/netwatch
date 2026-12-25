package dev.netwatch.read;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Reachability;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Cihazdan değer okur. Okuma testi önce erişime bakar, düzenli okuma erişimi zaten bilir. */
@Service
public class ReadingService {

    /** @param value erişim tamam değilse null, o durumda okumaya geçilmemiştir */
    public record Reading(CheckOutcome access, ReadOutcome value) {

        public boolean turnedAway() {
            return access.turnedAway() || value != null && value.failure() == ReadFailure.CONNECTION_LOST;
        }
    }

    private static final Logger log = LoggerFactory.getLogger(ReadingService.class);

    /** Art arda bu kadar soru cevapsız kalınca kalanlar sorulmaz, yoksa susan cihaz dakikalarca beklenir. */
    private static final int SILENCE_LIMIT = 2;

    /** Aralıklı susan ya da çok yavaş cihazda okuma bu süreyi geçince kalanlar sorulmaz. */
    private static final Duration TIME_LIMIT = Duration.ofSeconds(30);

    private static final ReadOutcome SKIPPED_SILENT = ReadOutcome.failure(
            ReadFailure.NOT_ASKED, null, "Üstündeki " + SILENCE_LIMIT + " değere cevap gelmedi");

    private final Reachability reachability;
    private final ModbusReader modbus;
    private final SnmpReader snmp;

    ReadingService(Reachability reachability, ModbusReader modbus, SnmpReader snmp) {
        this.reachability = reachability;
        this.modbus = modbus;
        this.snmp = snmp;
    }

    public Reading read(CheckTarget device, ReadPoint point) {
        CheckOutcome access = reachability.check(device);
        if (!access.readable()) {
            return new Reading(access, null);
        }
        CheckOutcome reached = access.reachable() ? access : new CheckOutcome(null, null, null, null);
        return new Reading(reached, readAll(device, List.of(point)).get(0));
    }

    /** Erişimi tamam olan cihazdan art arda okur. Sonuçlar noktalarla aynı sıradadır. */
    public List<ReadOutcome> readAll(CheckTarget device, List<? extends ReadPoint> points) {
        return readAll(device, points, TIME_LIMIT);
    }

    List<ReadOutcome> readAll(CheckTarget device, List<? extends ReadPoint> points, Duration limit) {
        List<ReadOutcome> outcomes = new ArrayList<>();
        long start = System.nanoTime();
        try (ValueReader.Session session = (device.protocol().isSnmp() ? snmp : modbus).open(device)) {
            int silent = 0;
            for (ReadPoint point : points) {
                ReadOutcome outcome;
                if (silent >= SILENCE_LIMIT) {
                    outcome = SKIPPED_SILENT;
                } else if (System.nanoTime() - start > limit.toNanos()) {
                    outcome = ReadOutcome.failure(
                            ReadFailure.NOT_ASKED, null, "Okuma " + limit.toSeconds() + " saniyeyi geçti");
                } else {
                    outcome = read(session, device, point);
                    silent = outcome.unanswered() ? silent + 1 : 0;
                }
                outcomes.add(outcome);
            }
        } catch (IOException e) {
            log.warn("Cihaza okuma için ulaşılamadı: {}", device.address(), e);
            return Collections.nCopies(points.size(), readFailed(e));
        }
        return outcomes;
    }

    private static ReadOutcome read(ValueReader.Session session, CheckTarget device, ReadPoint point) {
        try {
            return session.read(point);
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            log.warn("Değer okunamadı: {} {}", device.protocol(), device.address(), e);
            return readFailed(e);
        }
    }

    private static ReadOutcome readFailed(Exception e) {
        return ReadOutcome.failure(ReadFailure.READ_FAILED, null, e.getClass().getSimpleName());
    }
}
