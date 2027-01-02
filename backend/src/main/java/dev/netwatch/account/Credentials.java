package dev.netwatch.account;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

/** Giriş ekranından gelen ad ve şifre. */
public record Credentials(
        @NotBlank(message = "Kullanıcı adı yaz") @Size(max = 50, message = "Kullanıcı adı çok uzun") String name,
        @NotEmpty(message = "Şifre yaz") @Size(max = 200, message = "Şifre çok uzun") String password) {

    /** Şifre kayda yanlışlıkla yazılmasın. */
    @Override
    public String toString() {
        return name;
    }
}
