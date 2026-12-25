package dev.netwatch.device;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.Reason;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import java.time.Instant;

/** Tek bir kontrolün sonucu. En hızlı büyüyen tablo. */
@Entity
public class CheckResult {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long deviceId;
    private Instant checkedAt;
    private Double latencyMs;

    @Enumerated(EnumType.STRING)
    private Reason reason;

    private Boolean pingReplied;
    private String detail;

    protected CheckResult() {}

    CheckResult(Long deviceId, CheckOutcome outcome, Instant checkedAt) {
        this.deviceId = deviceId;
        this.checkedAt = checkedAt;
        this.latencyMs = outcome.latencyMs();
        this.reason = outcome.reason();
        this.pingReplied = outcome.pingReplied();
        this.detail = outcome.detail();
    }

    public Instant getCheckedAt() {
        return checkedAt;
    }

    public Double getLatencyMs() {
        return latencyMs;
    }

    public Reason getReason() {
        return reason;
    }

    public Boolean getPingReplied() {
        return pingReplied;
    }

    public String getDetail() {
        return detail;
    }
}
