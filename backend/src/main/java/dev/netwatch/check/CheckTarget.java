package dev.netwatch.check;

import java.time.Duration;
import java.util.Locale;

/**
 * Neye bakılacak?
 *
 * @param address   IP adresi ya da makine adı
 * @param port      ping için null
 * @param unitId    Modbus birim numarası (Slave ID), diğer protokollerde null
 * @param community SNMP topluluk adı. Diğer protokollerde ve kayıtlısının şifresi açılamayınca null
 * @param timeout   her adım için beklenecek en uzun süre
 */
public record CheckTarget(
        String address, Protocol protocol, Integer port, Integer unitId, String community, Duration timeout) {

    public int timeoutMs() {
        return (int) timeout.toMillis();
    }

    /** Bekleme süresi dışında aynıysa soru aynı yere gider, okunan değer aynı şeyin değeridir. */
    public boolean sameSource(CheckTarget other) {
        return equals(new CheckTarget(
                other.address, other.protocol, other.port, other.unitId, other.community, timeout));
    }

    /** Topluluk adı bir paroladır, kayda yanlışlıkla yazılmasın. */
    @Override
    public String toString() {
        return protocol + " " + address + (port == null ? "" : ":" + port);
    }

    /** TCP hattı: adres ve port. Ping ve SNMP bağlantı kurmaz, onlarda null. */
    public String line() {
        return port == null || protocol.isSnmp() ? null : address.toLowerCase(Locale.ROOT) + ":" + port;
    }
}
