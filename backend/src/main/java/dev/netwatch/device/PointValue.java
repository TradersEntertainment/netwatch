package dev.netwatch.device;

import dev.netwatch.read.ReadFailure;
import dev.netwatch.read.ReadOutcome;

/**
 * Modelin bir değerinin son okunuşu. Cihazın satırında JSON olarak durur.
 *
 * @param value   çarpanı ve eklemesi uygulanmış değer, okunamadıysa null
 * @param numeric değer sayı mı, yoksa ekranda olduğu gibi mi gösterilmeli?
 * @param failure null ise değer okundu
 * @param detail  okunamadıysa cihazın söylediği teknik ayrıntı
 */
public record PointValue(
        String name, String unit, String value, boolean numeric, ReadFailure failure, String detail) {

    static PointValue of(ModelPoint point, ReadOutcome read) {
        if (read.failure() != null) {
            return new PointValue(point.name(), point.unit(), null, false, read.failure(), read.detail());
        }
        String number = point.conversion().apply(read);
        String value = number != null ? number : read.value();
        return new PointValue(point.name(), point.unit(), value, number != null, null, null);
    }

    /** Modelde yalnızca adı ya da birimi değişen değer yeniden okunmayı beklemez. */
    PointValue relabelled(ModelPoint point) {
        return new PointValue(point.name(), point.unit(), value, numeric, failure, detail);
    }
}
