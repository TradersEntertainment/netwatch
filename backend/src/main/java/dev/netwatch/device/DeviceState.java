package dev.netwatch.device;

/** Cihazın durumu. Henüz hiç kontrol edilmediyse veritabanında boş durur. */
public enum DeviceState {
    /** Cevap veriyor. */
    OK,
    /** Cevap veriyor ama yavaş. */
    UYARI,
    /** Arka arkaya 3 kontroldür cevap yok. */
    ERISILEMEZ,
    /** Az önce geri geldi. */
    DUZELDI
}
