package dev.netwatch.device;

import jakarta.persistence.AttributeConverter;
import org.springframework.stereotype.Component;

/** Veritabanına giderken şifreli hâli yazılır, gelirken açılır. */
@Component
class SecretConverter implements AttributeConverter<Secret, String> {

    private final SecretBox box;

    SecretConverter(SecretBox box) {
        this.box = box;
    }

    @Override
    public String convertToDatabaseColumn(Secret secret) {
        return secret == null ? null : secret.sealed();
    }

    @Override
    public Secret convertToEntityAttribute(String sealed) {
        return sealed == null ? null : box.open(sealed);
    }
}
