package dev.netwatch.read;

/**
 * 32 bitlik sayının dört baytı register'lara hangi sırayla yazılmış? A en büyük, D en küçük bayttır.
 * İlk iki harf önce gelen register'dır.
 */
public enum RegisterOrder {
    ABCD(0, 1, 2, 3),
    CDAB(2, 3, 0, 1),
    BADC(1, 0, 3, 2),
    DCBA(3, 2, 1, 0);

    /** Büyükten küçüğe her bayt gelen verinin kaçıncısı */
    private final int[] places;

    RegisterOrder(int... places) {
        this.places = places;
    }

    /** Baytları büyükten küçüğe dizer. */
    byte[] sort(byte[] data) {
        byte[] sorted = new byte[places.length];
        for (int i = 0; i < places.length; i++) {
            sorted[i] = data[places[i]];
        }
        return sorted;
    }
}
