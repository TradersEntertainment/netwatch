package dev.netwatch.check;

import java.io.IOException;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * İşletim sisteminin ping komutunu kullanır.
 *
 * <p>Java'nın hazır isReachable yöntemi Linux'ta yönetici yetkisi ister, yetki yoksa sessizce
 * başka bir yönteme geçer. ping komutu yetki istemez ve ne yaptığı bellidir.
 */
@Component
class Pinger {

    record Reply(boolean replied, Double latencyMs, boolean noRoute) {}

    // Dilden bağımsız: "time=1.23 ms", "süre=12ms", "zaman<1ms"
    private static final Pattern TIME = Pattern.compile("[=<]\\s*(\\d+(?:\\.\\d+)?)\\s*ms");

    private static final String OS = System.getProperty("os.name").toLowerCase(Locale.ROOT);

    Reply ping(InetAddress host, Duration timeout) throws IOException, InterruptedException {
        ProcessBuilder builder = new ProcessBuilder(command(OS, host.getHostAddress(), timeout));
        builder.environment().put("LC_ALL", "C");
        Process process = builder.redirectErrorStream(true).start();
        try {
            if (!process.waitFor(timeout.toMillis() + 1500, TimeUnit.MILLISECONDS)) {
                return new Reply(false, null, false);
            }
            // Windows çıktıyı kendi kod sayfasıyla yazar. Aradığımız rakamlar her sayfada aynıdır.
            String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.ISO_8859_1);
            return parse(process.exitValue(), output);
        } finally {
            process.destroyForcibly();
        }
    }

    static List<String> command(String os, String ip, Duration timeout) {
        String millis = String.valueOf(timeout.toMillis());
        if (os.contains("win") && !os.contains("darwin")) {
            return List.of("ping", "-n", "1", "-w", millis, ip);
        }
        if (os.contains("mac")) {
            return List.of("ping", "-c", "1", "-W", millis, ip);
        }
        long seconds = Math.max(1, (timeout.toMillis() + 999) / 1000);
        return List.of("ping", "-c", "1", "-W", String.valueOf(seconds), ip);
    }

    /** Windows, yönlendirici "ulaşılamıyor" dediğinde de 0 ile çıkar. Bu yüzden süreye de bakılır. */
    static Reply parse(int exitCode, String output) {
        Matcher time = TIME.matcher(output);
        if (exitCode == 0 && time.find()) {
            return new Reply(true, Double.valueOf(time.group(1)), false);
        }
        return new Reply(false, null, output.toLowerCase(Locale.ROOT).contains("unreachable"));
    }
}
