package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.read.ReadFailure;
import dev.netwatch.read.ReadOutcome;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class PointValueTest {

    private static PointValue value(String text, String type, String scale) {
        return value(text, type, scale, "0");
    }

    private static PointValue value(String text, String type, String scale, String offset) {
        ModelPoint point = new ModelPoint(
                "Değer", "V", new BigDecimal(scale), new BigDecimal(offset), null, null, null, null, "1.3");
        return PointValue.of(point, new ReadOutcome(text, type, null, 1.0, null, null));
    }

    @ParameterizedTest
    @CsvSource({
        "222,          INT16,        0.1,  22.2,         true",
        "-55,          INT16,        0.01, -0.55,        true",
        "230.5,        FLOAT32,      1,    230.5,        true",
        "4.0E-5,       FLOAT32,      1,    0.00004,      true",
        "100,          UINT16,       1,    100,          true",
        "NaN,          FLOAT32,      0.1,  NaN,          false",
        "1,            BIT,          1,    1,            true",
        "7.10,         OCTET STRING, 1,    7.10,         false",
        "235,          OCTET STRING, 0.1,  23.5,         true",
        "Kapalı,       OCTET STRING, 0.1,  Kapalı,       false",
        "01:00:00,     TimeTicks,    1,    01:00:00,     false",
        "1e999999999,  OCTET STRING, 2,    1e999999999,  false",
        "1E-2147483647, OCTET STRING, 0.1, 1E-2147483647, false",
    })
    void carpanUygulanirYaziOlduguGibiKalir(String text, String type, String scale, String shown, boolean numeric) {
        PointValue result = value(text, type, scale);
        assertThat(result.value()).isEqualTo(shown);
        assertThat(result.numeric()).isEqualTo(numeric);
        assertThat(result.unit()).isEqualTo("V");
        assertThat(result.failure()).isNull();
    }

    /** Önce çarpılır, sonra eklenir. */
    @ParameterizedTest
    @CsvSource({
        "722,         UINT16,       0.1, -50,   22.2,        true",
        "222,         INT16,        1,   -273,  -51,         true",
        "100,         UINT16,       0.1, 0.5,   10.5,        true",
        "50,          UINT16,       1,   -50,   0,           true",
        "1,           BIT,          -1,  1,     0,           true",
        "4294967295,  UINT32,       1,   1,     4294967296,  true",
        "21,          OCTET STRING, 1,   -1,    20,          true",
        "7.10,        OCTET STRING, 1,   0,     7.10,        false",
        "NaN,         FLOAT32,      1,   -5,    NaN,         false",
        "Kapalı,      OCTET STRING, 1,   -5,    Kapalı,      false",
        "1e999999999, OCTET STRING, 1,   5,     1e999999999, false",
    })
    void carpimdanSonraEklenir(
            String text, String type, String scale, String offset, String shown, boolean numeric) {
        PointValue result = value(text, type, scale, offset);
        assertThat(result.value()).isEqualTo(shown);
        assertThat(result.numeric()).isEqualTo(numeric);
    }

    @Test
    void okunamayanDegerinSebebiKalir() {
        ModelPoint point = new ModelPoint(
                "Değer", null, BigDecimal.ONE, BigDecimal.ZERO, null, null, null, null, "1.3");
        ReadOutcome failed = new ReadOutcome(null, null, null, 1.0, ReadFailure.NO_SUCH_POINT, "noSuchObject");
        assertThat(PointValue.of(point, failed))
                .isEqualTo(new PointValue("Değer", null, null, false, ReadFailure.NO_SUCH_POINT, "noSuchObject"));
    }
}
