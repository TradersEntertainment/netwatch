package dev.netwatch.device;

/** İstenen kayıt yok, büyük ihtimalle az önce silindi. */
public class NotFoundException extends RuntimeException {

    private NotFoundException(String message) {
        super(message);
    }

    static NotFoundException device() {
        return new NotFoundException("Cihaz bulunamadı, silinmiş olabilir");
    }

    static NotFoundException model() {
        return new NotFoundException("Model bulunamadı, silinmiş olabilir");
    }
}
