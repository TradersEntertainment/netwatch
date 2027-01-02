package dev.netwatch.account;

import org.springframework.http.HttpStatus;

/** Giriş ya da kullanıcı oluşturma kabul edilmedi. Hata bir kutuya ait değilse field boştur. */
class RefusedException extends RuntimeException {

    private final HttpStatus status;
    private final String field;

    RefusedException(HttpStatus status, String field, String message) {
        super(message);
        this.status = status;
        this.field = field;
    }

    HttpStatus status() {
        return status;
    }

    String field() {
        return field;
    }
}
