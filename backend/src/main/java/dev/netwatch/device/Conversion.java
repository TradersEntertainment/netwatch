package dev.netwatch.device;

import dev.netwatch.read.ReadOutcome;
import java.math.BigDecimal;
import java.util.Set;

/** Cihazdan gelen sayı gerçek değere nasıl çevrilir? Sonuç = gelen × scale + offset. */
record Conversion(BigDecimal scale, BigDecimal offset) {

    static final String SCALE_ZERO = "Çarpan 0 olamaz";
    static final String SCALE_TOO_LONG = "Çarpan çok uzun";
    static final String OFFSET_TOO_LONG = "Eklenecek sayı çok uzun";

    /** Bunlar sayıya benzese de sayı değildir: "7.10" sürümü 7,1 diye gösterilmemeli. */
    private static final Set<String> TEXT_TYPES =
            Set.of("OCTET STRING", "OBJECT IDENTIFIER", "IpAddress", "TimeTicks", "Opaque");

    /** Formda boş bırakılan çarpan 1, ekleme 0 sayılır. */
    static Conversion of(BigDecimal scale, BigDecimal offset) {
        return new Conversion(scale != null ? scale : BigDecimal.ONE, offset != null ? offset : BigDecimal.ZERO);
    }

    static boolean usable(BigDecimal scale) {
        return scale == null || scale.signum() != 0;
    }

    /** Gelen sayıyı değiştiriyor mu? */
    boolean changes() {
        return scale.compareTo(BigDecimal.ONE) != 0 || offset.signum() != 0;
    }

    /**
     * Okunan değer sayı değilse null döner. Bazı cihazlar sayıyı yazı olarak yollar, çarpan ya da
     * ekleme yazılmışsa o da sayı sayılır.
     */
    String apply(ReadOutcome read) {
        if (!changes() && TEXT_TYPES.contains(read.type())) {
            return null;
        }
        try {
            BigDecimal number = new BigDecimal(read.value().strip()).multiply(scale);
            // Cihazdan gelen "1e999999999" yazısı toplanırken ya da açık yazılırken belleği doldururdu
            if (Math.abs((long) number.scale()) > 100) {
                return null;
            }
            return number.add(offset).stripTrailingZeros().toPlainString();
        } catch (NumberFormatException | ArithmeticException e) {
            return null; // yazı, NaN ya da üssü sınıra dayanan sayı
        }
    }
}
