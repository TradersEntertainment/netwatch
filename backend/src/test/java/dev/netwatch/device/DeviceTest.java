package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.Protocol;
import dev.netwatch.check.Reason;
import java.time.Instant;
import org.junit.jupiter.api.Test;

class DeviceTest {

    private static final Instant START = Instant.parse("2026-12-25T10:00:00Z");

    private static Instant minute(int minute) {
        return START.plusSeconds(60L * minute);
    }

    @Test
    void netWatchinKendiHatasiIlkHataSayilmaz() {
        TargetRequest target = new TargetRequest("10.20.3.11", Protocol.PING, null, null, null, null);
        Device device = new Device(new DeviceRequest("Pompa", target, null, 30, null, true), null, null, START);
        device.record(CheckOutcome.success(1), minute(1));
        device.record(CheckOutcome.failure(Reason.CHECK_FAILED, null), minute(2));
        assertThat(device.getFirstFailedAt()).isNull();

        device.record(CheckOutcome.failure(Reason.TIMEOUT, null), minute(3));
        device.record(CheckOutcome.failure(Reason.NO_ROUTE, null), minute(4));
        assertThat(device.getFirstFailedAt()).isEqualTo(minute(3));
        assertThat(device.getLastAnsweredAt()).isEqualTo(minute(1));

        // Kendi arızasını bildiren cihaz cevap vermiştir, ardından susarsa bu yeni bir kopmadır
        device.record(CheckOutcome.failure(Reason.DEVICE_ERROR, null), minute(5));
        assertThat(device.getFirstFailedAt()).isEqualTo(minute(3));
        device.record(CheckOutcome.failure(Reason.TIMEOUT, null), minute(6));
        assertThat(device.getFirstFailedAt()).isEqualTo(minute(6));
    }
}
