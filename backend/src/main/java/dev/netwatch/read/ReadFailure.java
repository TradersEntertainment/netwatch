package dev.netwatch.read;

/** Cihaza erişildi ama değer okunamadı, neden? Ekrandaki açıklama bu değerden üretilir. */
public enum ReadFailure {
    /** Cihazda böyle bir adres ya da OID yok. */
    NO_SUCH_POINT,
    /** Cihaz bu register tipini tanımıyor (Modbus hata kodu 1). */
    UNSUPPORTED_TYPE,
    /** Cihaz soruyu anladı ama kabul etmedi (Modbus hata kodu 3, SNMP'de erişim izni yok). */
    REJECTED,
    /** Cihaz meşgul, sonra dene dedi (Modbus hata kodu 5 ve 6). */
    BUSY,
    /** Cihaz okurken kendi içinde hata aldı. */
    DEVICE_ERROR,
    /** Ağ geçidi cevap verdi ama arkasındaki cihaza ulaşamadı (Modbus hata kodu 10 ve 11). */
    GATEWAY_TARGET,
    /** Cihaz az önce cevap veriyordu, bu soruya cevap vermedi. */
    NO_ANSWER,
    /** Cihaz az önce cevap veriyordu, okurken bağlantı koptu ya da kurulamadı. */
    CONNECTION_LOST,
    /** Sıra bu değere gelmedi: öncekiler cevapsız kaldı ya da okuma çok uzadı. */
    NOT_ASKED,
    /** Gelen cevap sorulan soruya uymuyor. */
    PROTOCOL_ERROR,
    /** Okumayı NetWatch yapamadı. Cihaz hakkında bir şey söylemez. */
    READ_FAILED
}
