package dev.netwatch.device;

class ModelInUseException extends RuntimeException {

    ModelInUseException(long users) {
        super("Bu modeli %d cihaz kullanıyor. Önce onların modelini değiştir.".formatted(users));
    }
}
