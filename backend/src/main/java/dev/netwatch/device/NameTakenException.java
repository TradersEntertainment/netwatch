package dev.netwatch.device;

class NameTakenException extends RuntimeException {

    NameTakenException(String message) {
        super(message);
    }
}
