package dev.netwatch.device;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.Reason;

/**
 * Alarm kuralları: eski durum + yeni sonuç = yeni durum.
 *
 * <pre>
 * OK          -> UYARI        cevap geldi ama gecikme eşiği aşıldı
 * OK, UYARI   -> ERISILEMEZ   arka arkaya 3 kontrol başarısız
 * ERISILEMEZ  -> DUZELDI      ilk başarılı kontrol
 * DUZELDI     -> OK           bir sonraki başarılı kontrol
 * </pre>
 */
final class StateMachine {

    static final int FAILURE_LIMIT = 3;

    record Step(DeviceState state, int failures) {}

    private StateMachine() {}

    static Step next(DeviceState state, int failures, CheckOutcome outcome, Integer latencyWarnMs) {
        if (outcome.reason() == Reason.CHECK_FAILED) {
            return new Step(state, failures); // kendi hatamız yüzünden cihazı suçlama
        }
        if (!outcome.reachable()) {
            // Tek bir kayıp paket için alarm verme: 3'e kadar eski durumda bekle.
            int total = failures + 1;
            return new Step(total >= FAILURE_LIMIT ? DeviceState.ERISILEMEZ : state, total);
        }
        if (state == DeviceState.ERISILEMEZ) {
            return new Step(DeviceState.DUZELDI, 0);
        }
        boolean slow = latencyWarnMs != null && outcome.latencyMs() > latencyWarnMs;
        return new Step(slow ? DeviceState.UYARI : DeviceState.OK, 0);
    }
}
