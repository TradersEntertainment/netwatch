package dev.netwatch.device;

/** Alanın kendisi doğru yazılmış ama kayıtlı başka bir şeyle uyuşmuyor. */
class InvalidFieldException extends RuntimeException {

    private final String field;

    InvalidFieldException(String field, String message) {
        super(message);
        this.field = field;
    }

    String field() {
        return field;
    }
}
