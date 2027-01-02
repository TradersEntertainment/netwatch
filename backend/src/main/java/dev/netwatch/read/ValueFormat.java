package dev.netwatch.read;

import java.nio.ByteBuffer;

/** Bir register 16 bittir. Büyük ya da ondalıklı sayılar arka arkaya iki register'a yazılır. */
public enum ValueFormat {
    UINT16(1),
    INT16(1),
    UINT32(2),
    INT32(2),
    FLOAT32(2);

    private final int registers;

    ValueFormat(int registers) {
        this.registers = registers;
    }

    int registers() {
        return registers;
    }

    /** @param order tek register'lık değerlerde kullanılmaz, null olabilir */
    String decode(byte[] data, RegisterOrder order) {
        ByteBuffer buffer = ByteBuffer.wrap(registers == 2 ? order.sort(data) : data);
        return switch (this) {
            case UINT16 -> String.valueOf(Short.toUnsignedInt(buffer.getShort()));
            case INT16 -> String.valueOf(buffer.getShort());
            case UINT32 -> Integer.toUnsignedString(buffer.getInt());
            case INT32 -> String.valueOf(buffer.getInt());
            case FLOAT32 -> String.valueOf(buffer.getFloat());
        };
    }
}
