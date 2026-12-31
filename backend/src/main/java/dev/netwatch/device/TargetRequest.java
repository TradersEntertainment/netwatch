package dev.netwatch.device;

import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Duration;

/**
 * Formdan gelen hedef. Protokolün kullanmadığı alanlar yok sayılır.
 *
 * @param community boşsa cihazın kayıtlı community'si kullanılır, kayıtlısı hiçbir zaman geri yollanmaz
 */
public record TargetRequest(
        @NotBlank(message = "Adres yaz")
                @Size(max = 253, message = "Adres çok uzun")
                @Pattern(regexp = ADDRESS, message = "Geçerli bir IP adresi ya da makine adı yaz")
                String address,
        @NotNull(message = "Protokol seç") Protocol protocol,
        @Min(value = 1, message = "Port 1 ile 65535 arasında olmalı")
                @Max(value = 65535, message = "Port 1 ile 65535 arasında olmalı")
                Integer port,
        @Min(value = 0, message = "Slave ID 0 ile 255 arasında olmalı")
                @Max(value = 255, message = "Slave ID 0 ile 255 arasında olmalı")
                Integer unitId,
        @Size(max = 100, message = "Community çok uzun") String community,
        @Min(value = 100, message = "Bekleme süresi 100 ile 10000 ms arasında olmalı")
                @Max(value = 10_000, message = "Bekleme süresi 100 ile 10000 ms arasında olmalı")
                Integer timeoutMs) {

    // Yalnızca rakam ve noktadan oluşuyorsa tam bir IPv4 adresi olmalı. Yoksa Java "192.168.1"
    // yazısını 192.168.0.1 sayar ve yanlış cihaza bakılır.
    private static final String OCTET = "(25[0-5]|2[0-4]\\d|1?\\d?\\d)";
    private static final String IPV4 = "(" + OCTET + "\\.){3}" + OCTET;
    private static final String IPV6 = "[0-9A-Fa-f:]*:[0-9A-Fa-f:.]*";
    private static final String NAME = "(?=.*[A-Za-z])[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?";
    // Boş adrese burada kızılmaz, ona "Adres yaz" denir.
    static final String ADDRESS = "\\s*(" + IPV4 + "|" + IPV6 + "|" + NAME + ")?\\s*";

    @AssertTrue(message = "Port yaz")
    public boolean isPortPresent() {
        return protocol != Protocol.TCP || port != null;
    }

    boolean hasCommunity() {
        return community != null && !community.isBlank();
    }

    /** @param secret sorulacak community: yazılan ya da kayıtlı olan */
    CheckTarget toTarget(Secret secret) {
        boolean modbus = protocol == Protocol.MODBUS_TCP;
        return new CheckTarget(
                address.strip(),
                protocol,
                protocol == Protocol.PING ? null : port != null ? port : protocol.defaultPort(),
                modbus ? (unitId != null ? unitId : 1) : null,
                secret != null ? secret.plain() : null,
                Duration.ofMillis(timeoutMs != null ? timeoutMs : 3000));
    }

    /** Community bir paroladır, kayda yanlışlıkla yazılmasın. */
    @Override
    public String toString() {
        return protocol + " " + address + (port == null ? "" : ":" + port);
    }
}
