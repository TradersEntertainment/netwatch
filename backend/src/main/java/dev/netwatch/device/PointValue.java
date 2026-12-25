package dev.netwatch.device;

import dev.netwatch.read.ReadFailure;
import dev.netwatch.read.ReadOutcome;
import java.math.BigDecimal;
import java.util.Set;

/**
 * Modelin bir değerinin son okunuşu. Cihazın satırında JSON olarak durur.
 *
 * @param value   çarpanla çarpılmış değer, okunamadıysa null
 * @param numeric değer sayı mı, yoksa ekranda olduğu gibi mi gösterilmeli?
 * @param failure null ise değer okundu
 * @param detail  okunamadıysa cihazın söylediği teknik ayrıntı
 */
public record PointValue(
        String name, String unit, String value, boolean numeric, ReadFailure failure, String detail) {

    /** Bunlar sayıya benzese de sayı değildir: "7.10" sürümü 7,1 diye gösterilmemeli. */
    private static final Set<String> TEXT_TYPES =
            Set.of("OCTET STRING", "OBJECT IDENTIFIER", "IpAddress", "TimeTicks", "Opaque");

    static PointValue of(ModelPoint point, ReadOutcome read) {
        if (read.failure() != null) {
            return new PointValue(point.name(), point.unit(), null, false, read.failure(), read.detail());
        }
        BigDecimal number = number(point, read);
        String value = number != null ? number.stripTrailingZeros().toPlainString() : read.value();
        return new PointValue(point.name(), point.unit(), value, number != null, null, null);
    }

    /** Modelde yalnızca adı ya da birimi değişen değer yeniden okunmayı beklemez. */
    PointValue relabelled(ModelPoint point) {
        return new PointValue(point.name(), point.unit(), value, numeric, failure, detail);
    }

    /** Bazı cihazlar sayıyı yazı olarak yollar. Çarpan yazılmışsa o da sayı sayılır. */
    private static BigDecimal number(ModelPoint point, ReadOutcome read) {
        boolean scaled = point.scale().compareTo(BigDecimal.ONE) != 0;
        if (!scaled && TEXT_TYPES.contains(read.type())) {
            return null;
        }
        try {
            BigDecimal number = new BigDecimal(read.value().strip()).multiply(point.scale());
            // Cihazdan gelen "1e999999999" yazısı açık yazılsa belleği doldururdu
            return Math.abs((long) number.scale()) > 100 ? null : number;
        } catch (NumberFormatException | ArithmeticException e) {
            return null; // yazı, NaN ya da üssü sınıra dayanan sayı
        }
    }
}
