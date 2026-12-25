package dev.netwatch.device;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * Cihaz ekleme ve düzenleme formu.
 *
 * @param modelId null ise yalnızca erişime bakılır, değer okunmaz
 */
public record DeviceRequest(
        @NotBlank(message = "Ad yaz") @Size(max = 100, message = "Ad en fazla 100 karakter olabilir") String name,
        @NotNull(message = "Adres yaz") @Valid TargetRequest target,
        Long modelId,
        @NotNull(message = "Kontrol aralığı yaz")
                @Min(value = 5, message = "Kontrol aralığı 5 ile 86400 saniye arasında olmalı")
                @Max(value = 86_400, message = "Kontrol aralığı 5 ile 86400 saniye arasında olmalı")
                Integer intervalSeconds,
        @Min(value = 1, message = "Yavaş sayılma sınırı en az 1 ms olmalı") Integer latencyWarnMs,
        boolean enabled) {}
