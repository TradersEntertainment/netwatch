package dev.netwatch.read;

/**
 * Modbus'ta okunacak yer. Birim numarası (Slave ID) cihazın kendi ayarındadır.
 *
 * @param address 0'dan başlar. Belgelerdeki 40001, burada HOLDING_REGISTER 0'dır
 * @param format  register'daki bitler nasıl sayıya çevrilecek, COIL ve DISCRETE_INPUT'ta kullanılmaz
 * @param order   baytların sırası, yalnızca iki register'lık değerlerde doludur
 */
public record ModbusPoint(RegisterType type, int address, ValueFormat format, RegisterOrder order)
        implements ReadPoint {

    public enum RegisterType {
        COIL,
        DISCRETE_INPUT,
        HOLDING_REGISTER,
        INPUT_REGISTER;

        boolean isBit() {
            return this == COIL || this == DISCRETE_INPUT;
        }
    }

    /** Sıra yazılmamışsa ABCD'dir. Tek register'lık değerde ve bitte sıra olmaz, yazılsa da atılır. */
    public ModbusPoint {
        boolean wide = !type.isBit() && format.registers() == 2;
        order = !wide ? null : order != null ? order : RegisterOrder.ABCD;
    }
}
