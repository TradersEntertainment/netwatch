package dev.netwatch.device;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.Reason;
import java.time.Instant;

/** Bir kontrolün ekrana giden hâli. reason boşsa cihaz cevap verdi. */
public record ResultView(Instant checkedAt, Reason reason, Double latencyMs, Boolean pingReplied, String detail) {

    static ResultView of(CheckOutcome outcome, Instant now) {
        return new ResultView(now, outcome.reason(), outcome.latencyMs(), outcome.pingReplied(), outcome.detail());
    }

    static ResultView of(CheckResult row) {
        return new ResultView(
                row.getCheckedAt(), row.getReason(), row.getLatencyMs(), row.getPingReplied(), row.getDetail());
    }

    static ResultView lastOf(Device device) {
        if (device.getLastCheckedAt() == null) {
            return null;
        }
        return new ResultView(
                device.getLastCheckedAt(),
                device.getLastReason(),
                device.getLastLatencyMs(),
                device.getLastPingReplied(),
                device.getLastDetail());
    }
}
