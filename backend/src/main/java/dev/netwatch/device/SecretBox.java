package dev.netwatch.device;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.FileAttribute;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Set;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Parolaları şifreler ve açar (AES-256-GCM). Anahtar veritabanında değil ayrı bir dosyadadır, bu
 * yüzden yalnızca veritabanını ele geçiren parolaları okuyamaz. Dosya ilk açılışta kendiliğinden oluşur.
 */
@Component
class SecretBox {

    private static final Logger log = LoggerFactory.getLogger(SecretBox.class);

    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int KEY_BYTES = 32;
    private static final int NONCE_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final SecureRandom random = new SecureRandom();
    private final SecretKey key;

    SecretBox(@Value("${netwatch.key-file}") String file) throws IOException {
        Path path = Path.of(file).toAbsolutePath();
        if (Files.notExists(path)) {
            create(path);
        }
        key = read(path);
    }

    private void create(Path path) throws IOException {
        byte[] bytes = new byte[KEY_BYTES];
        random.nextBytes(bytes);
        Files.createDirectories(path.getParent());
        // Windows'ta bu izinler yoktur, orada dosyayı kullanıcının kendi klasörü korur
        FileAttribute<?>[] onlyOwner = FileSystems.getDefault().supportedFileAttributeViews().contains("posix")
                ? new FileAttribute<?>[] {
                    PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))
                }
                : new FileAttribute<?>[0];
        try (var out = Files.newByteChannel(
                path, Set.of(StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE), onlyOwner)) {
            out.write(ByteBuffer.wrap(Base64.getEncoder().encode(bytes)));
        }
        log.info("Parolaları şifreleyen yeni anahtar oluşturuldu: {}", path);
    }

    private static SecretKey read(Path path) throws IOException {
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(Files.readString(path).strip());
        } catch (IllegalArgumentException e) {
            bytes = new byte[0];
        }
        if (bytes.length != KEY_BYTES) {
            throw new IllegalStateException("Anahtar dosyası bozuk: " + path
                    + ". Yedeği varsa yerine koy. Yoksa dosyayı sil, sonra SNMP cihazlarının community'sini yeniden yaz.");
        }
        return new SecretKeySpec(bytes, "AES");
    }

    /** Aynı parola her seferinde başka görünür: aynı parolayı kullanan cihazlar da anlaşılmaz. */
    Secret seal(String plain) {
        byte[] nonce = new byte[NONCE_BYTES];
        random.nextBytes(nonce);
        try {
            byte[] hidden = cipher(Cipher.ENCRYPT_MODE, nonce).doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] all = ByteBuffer.allocate(NONCE_BYTES + hidden.length).put(nonce).put(hidden).array();
            return new Secret(Base64.getEncoder().encodeToString(all), plain);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Parola şifrelenemedi", e);
        }
    }

    /** Anahtar değiştiyse ya da kayıt bozulduysa plain null olur. Öbür cihazlar bundan etkilenmez. */
    Secret open(String sealed) {
        try {
            byte[] all = Base64.getDecoder().decode(sealed);
            ByteBuffer in = ByteBuffer.wrap(all);
            byte[] nonce = new byte[NONCE_BYTES];
            in.get(nonce);
            byte[] plain = cipher(Cipher.DECRYPT_MODE, nonce).doFinal(all, NONCE_BYTES, in.remaining());
            return new Secret(sealed, new String(plain, StandardCharsets.UTF_8));
        } catch (GeneralSecurityException | RuntimeException e) {
            return new Secret(sealed, null);
        }
    }

    private Cipher cipher(int mode, byte[] nonce) throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(mode, key, new GCMParameterSpec(TAG_BITS, nonce));
        return cipher;
    }
}
