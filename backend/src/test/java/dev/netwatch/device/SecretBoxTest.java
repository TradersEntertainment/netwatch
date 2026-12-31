package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class SecretBoxTest {

    @TempDir
    Path folder;

    private SecretBox box(String file) throws IOException {
        return new SecretBox(folder.resolve(file).toString());
    }

    @Test
    void sifrelenirVeYenidenBaslayincaAyniAnahtarlaAcilir() throws IOException {
        Secret secret = box("yeni/klasor/anahtar").seal("Gizli-ğüşİ 1");
        assertThat(secret.sealed()).doesNotContain("Gizli");
        assertThat(box("yeni/klasor/anahtar").open(secret.sealed())).isEqualTo(secret);
    }

    @Test
    void ayniParolaHerSeferindeBaskaGorunur() throws IOException {
        SecretBox box = box("anahtar");
        assertThat(box.seal("public").sealed()).isNotEqualTo(box.seal("public").sealed());
    }

    @Test
    void baskaAnahtarlaAcilmazSifreliHaliKaybolmaz() throws IOException {
        String sealed = box("eski").seal("gizli").sealed();
        assertThat(box("yeni").open(sealed)).isEqualTo(new Secret(sealed, null));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "public", "şifresiz yazı", "AAAA", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"})
    void bozukKayitAcilmazHataDaVermez(String sealed) throws IOException {
        assertThat(box("anahtar").open(sealed).plain()).isNull();
    }

    @Test
    void bozukAnahtarDosyasininUstuneYazilmaz() throws IOException {
        Path file = Files.writeString(folder.resolve("anahtar"), "bozuk");
        assertThatThrownBy(() -> box("anahtar"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Anahtar dosyası bozuk");
        assertThat(file).hasContent("bozuk");
    }

    @Test
    void anahtariYalnizcaSahibiOkur() throws IOException {
        Assumptions.assumeTrue(FileSystems.getDefault().supportedFileAttributeViews().contains("posix"));
        box("anahtar");
        assertThat(PosixFilePermissions.toString(Files.getPosixFilePermissions(folder.resolve("anahtar"))))
                .isEqualTo("rw-------");
    }
}
