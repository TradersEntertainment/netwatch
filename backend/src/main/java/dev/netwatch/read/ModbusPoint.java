package dev.netwatch.read;

/**
 * Modbus'ta okunacak yer. Birim numarası (Slave ID) cihazın kendi ayarındadır.
 *
 * @param address 0'dan başlar. Belgelerdeki 40001, burada HOLDING_REGISTER 0'dır
 * @param format  register'daki bitler nasıl sayıya çevrilecek, COIL ve DISCRETE_INPUT'ta kullanılmaz
 */
public record ModbusPoint(RegisterType type, int address, ValueFormat format) implements ReadPoint {

    public enum RegisterType {
        COIL,
        DISCRETE_INPUT,
        HOLDING_REGISTER,
        INPUT_REGISTER
    }
}
