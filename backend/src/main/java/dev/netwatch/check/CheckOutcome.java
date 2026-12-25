package dev.netwatch.check;

/**
 * Ne çıktı?
 *
 * @param reason      null ise cihaz cevap verdi
 * @param latencyMs   cevap süresi, yalnızca başarılıysa dolu
 * @param pingReplied başarısız kontrolden sonra atılan ping'e cevap geldi mi, bakılmadıysa null
 * @param detail      kütüphanenin ya da cihazın söylediği teknik ayrıntı
 */
public record CheckOutcome(Reason reason, Double latencyMs, Boolean pingReplied, String detail) {

    public static CheckOutcome success(double latencyMs) {
        return new CheckOutcome(null, latencyMs, null, null);
    }

    public static CheckOutcome failure(Reason reason, String detail) {
        return new CheckOutcome(reason, null, null, detail);
    }

    public boolean reachable() {
        return reason == null;
    }

    /** Bağlantı geri çevrildi. Cihaz başka bir bağlantıyla meşgul olabilir. */
    public boolean turnedAway() {
        return reason == Reason.CONNECTION_CLOSED || reason == Reason.REFUSED;
    }

    /** Cihazdan değer istenebilir mi? Hata kodu 4, erişim için yoklanan register'a aittir, başkaları okunabilir. */
    public boolean readable() {
        return reachable() || reason == Reason.DEVICE_ERROR;
    }

    CheckOutcome withPing(Boolean replied) {
        return new CheckOutcome(reason, latencyMs, replied, detail);
    }
}
