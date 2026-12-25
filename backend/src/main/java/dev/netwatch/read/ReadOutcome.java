package dev.netwatch.read;

/**
 * Tek bir okumanın sonucu: değer ve cevap süresi ya da hatanın sebebi.
 *
 * @param value     okunan değer, okunamadıysa null
 * @param type      değerin türü, örneğin FLOAT32 ya da OCTET STRING
 * @param raw       cihazdan gelen ham register'lar (onaltılık), yalnızca Modbus'ta
 * @param latencyMs cevap süresi. Cihaz "yapamam" dediyse de doludur
 * @param failure   null ise değer okundu
 * @param detail    cihazın söylediği teknik ayrıntı
 */
public record ReadOutcome(
        String value, String type, String raw, Double latencyMs, ReadFailure failure, String detail) {

    /** Cihazdan ses çıkmadı. "Öyle bir register yok" ise bir cevaptır. */
    public boolean unanswered() {
        return failure == ReadFailure.NO_ANSWER
                || failure == ReadFailure.CONNECTION_LOST
                || failure == ReadFailure.GATEWAY_TARGET
                || failure == ReadFailure.NOT_ASKED;
    }

    static ReadOutcome success(String value, String type, String raw, double latencyMs) {
        return new ReadOutcome(value, type, raw, latencyMs, null, null);
    }

    static ReadOutcome failure(ReadFailure failure, Double latencyMs, String detail) {
        return new ReadOutcome(null, null, null, latencyMs, failure, detail);
    }
}
