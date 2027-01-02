package dev.netwatch.account;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;

/** İlk açılışta oluşturulan kullanıcı. */
public record NewAccount(
        @NotBlank(message = "Kullanıcı adı yaz") @Size(max = 50, message = "Kullanıcı adı çok uzun") String name,
        @NotNull(message = TOO_SHORT) @Size(min = 10, message = TOO_SHORT) String password) {

    private static final String TOO_SHORT = "Şifre en az 10 karakter olmalı";
    private static final int BCRYPT_BYTES = 72;

    /** bcrypt 72 bayttan sonrasına bakmaz. Türkçe harfler iki bayttır. */
    @AssertTrue(message = "Şifre çok uzun")
    public boolean isPasswordFits() {
        return password == null || password.getBytes(StandardCharsets.UTF_8).length <= BCRYPT_BYTES;
    }

    /** Şifre kayda yanlışlıkla yazılmasın. */
    @Override
    public String toString() {
        return name;
    }
}
