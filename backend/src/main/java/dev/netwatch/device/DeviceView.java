package dev.netwatch.device;

import java.time.Instant;
import java.util.List;

/**
 * Cihazın ekrana giden hâli.
 *
 * @param lastAnsweredAt şimdiki ayarıyla en son ne zaman cevap verdi, hiç vermediyse null
 * @param firstFailedAt  son kopmanın ilk hatası, cihaz düzelse de kalır. Hiç hata olmadıysa null
 * @param values         modelin son okunan değerleri. Modeli yoksa ya da hiç okunmadıysa null
 */
public record DeviceView(
        Long id,
        String name,
        TargetRequest target,
        Long modelId,
        int intervalSeconds,
        Integer latencyWarnMs,
        boolean enabled,
        DeviceState state,
        int consecutiveFailures,
        ResultView last,
        Instant lastAnsweredAt,
        Instant firstFailedAt,
        List<PointValue> values,
        Instant valuesReadAt) {

    static DeviceView of(Device device) {
        return new DeviceView(
                device.getId(),
                device.getName(),
                new TargetRequest(
                        device.getAddress(),
                        device.getProtocol(),
                        device.getPort(),
                        device.getUnitId(),
                        device.getCommunity(),
                        device.getTimeoutMs()),
                device.getModelId(),
                device.getIntervalSeconds(),
                device.getLatencyWarnMs(),
                device.isEnabled(),
                device.getState(),
                device.getConsecutiveFailures(),
                ResultView.lastOf(device),
                device.getLastAnsweredAt(),
                device.getFirstFailedAt(),
                device.getLastValues(),
                device.getLastReadAt());
    }
}
