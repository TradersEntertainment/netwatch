package dev.netwatch.check;

/** Kontrol neden başarısız oldu? Ekrandaki açıklama ve öneri bu değerden üretilir. */
public enum Reason {
    /** Yazılan makine adı hiçbir adrese karşılık gelmiyor. */
    NAME_NOT_FOUND,
    /** Ağ, o adrese giden bir yol olmadığını söyledi. */
    NO_ROUTE,
    /** Süre doldu, hiçbir şey gelmedi. */
    TIMEOUT,
    /** Cihaz ayakta ama bu portu dinleyen bir program yok. */
    REFUSED,
    /** Port açıldı, soru soruldu, cevap gelmedi. */
    NO_RESPONSE,
    /** Cihaz bağlantıyı kabul edip cevap vermeden kapattı. */
    CONNECTION_CLOSED,
    /** Cevap geldi ama beklenen protokole uymuyor. */
    PROTOCOL_ERROR,
    /** Ağ geçidi cevap verdi ama arkasındaki cihaza ulaşamadı (Modbus hata kodu 10 ve 11). */
    GATEWAY_TARGET,
    /** Cihaz cevap verdi ve kendi arızasını bildirdi (Modbus hata kodu 4). */
    DEVICE_ERROR,
    /** Cihazın kayıtlı community'sinin şifresi açılamadı, soru hiç sorulmadı. */
    COMMUNITY_UNREADABLE,
    /** Kontrolü NetWatch yapamadı. Cihaz hakkında bir şey söylemez. */
    CHECK_FAILED
}
