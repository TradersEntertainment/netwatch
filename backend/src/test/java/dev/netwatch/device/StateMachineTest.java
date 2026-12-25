package dev.netwatch.device;

import static dev.netwatch.device.DeviceState.DUZELDI;
import static dev.netwatch.device.DeviceState.ERISILEMEZ;
import static dev.netwatch.device.DeviceState.OK;
import static dev.netwatch.device.DeviceState.UYARI;
import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.Reason;
import dev.netwatch.device.StateMachine.Step;
import org.junit.jupiter.api.Test;

class StateMachineTest {

    private static final CheckOutcome FAST = CheckOutcome.success(5);
    private static final CheckOutcome SLOW = CheckOutcome.success(900);
    private static final CheckOutcome FAILED = CheckOutcome.failure(Reason.TIMEOUT, null);

    private static Step next(DeviceState state, int failures, CheckOutcome outcome) {
        return StateMachine.next(state, failures, outcome, 500);
    }

    @Test
    void ucuncuHatayaKadarBeklenir() {
        assertThat(next(OK, 0, FAILED)).isEqualTo(new Step(OK, 1));
        assertThat(next(OK, 1, FAILED)).isEqualTo(new Step(OK, 2));
        assertThat(next(OK, 2, FAILED)).isEqualTo(new Step(ERISILEMEZ, 3));
        assertThat(next(null, 2, FAILED)).isEqualTo(new Step(ERISILEMEZ, 3));
    }

    @Test
    void arayaGirenBasariSayaciSifirlar() {
        assertThat(next(OK, 2, FAST)).isEqualTo(new Step(OK, 0));
    }

    @Test
    void geriGelenCihaz() {
        assertThat(next(ERISILEMEZ, 7, FAST)).isEqualTo(new Step(DUZELDI, 0));
        assertThat(next(DUZELDI, 0, FAST)).isEqualTo(new Step(OK, 0));
        assertThat(next(DUZELDI, 0, SLOW)).isEqualTo(new Step(UYARI, 0));
    }

    @Test
    void yavasCihaz() {
        assertThat(next(OK, 0, SLOW)).isEqualTo(new Step(UYARI, 0));
        assertThat(next(UYARI, 0, FAST)).isEqualTo(new Step(OK, 0));
        assertThat(StateMachine.next(OK, 0, SLOW, null)).isEqualTo(new Step(OK, 0));
    }

    @Test
    void kendiHatamizCihazinDurumunuDegistirmez() {
        CheckOutcome ours = CheckOutcome.failure(Reason.CHECK_FAILED, null);
        assertThat(next(OK, 2, ours)).isEqualTo(new Step(OK, 2));
    }
}
