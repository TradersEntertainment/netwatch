package dev.netwatch.device;

/**
 * Cihazın gizli tutulan parolası (SNMP community). Veritabanına yalnızca şifreli hâli yazılır.
 *
 * @param sealed şifreli hâli
 * @param plain  açık hâli. Şifresi eldeki anahtarla açılamıyorsa null, o zaman da şifreli hâli kaybolmaz
 */
record Secret(String sealed, String plain) {

    /** Kayda ya da hata mesajına yanlışlıkla yazılmasın. */
    @Override
    public String toString() {
        return "***";
    }
}
