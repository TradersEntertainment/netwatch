package dev.netwatch.account;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import dev.netwatch.DatabaseTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.stream.IntStream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/** Giriş, çerezleriyle birlikte gerçek HTTP üzerinden denenir. */
@DatabaseTest
@ExtendWith(OutputCaptureExtension.class)
class AccountApiTest {

    private static final String PASSWORD = "doğru at pil zımba";
    private static final String OMER = account("omer", PASSWORD);
    private static final String PING = """
            {"name": "Santral", "target": {"address": "127.0.0.1", "protocol": "PING"},
             "intervalSeconds": 30, "enabled": true}""";

    @LocalServerPort
    int port;

    @Autowired
    JdbcClient database;

    @Autowired
    LoginGuard guard;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping addresses;

    private final HttpClient client = HttpClient.newHttpClient();

    @BeforeEach
    @AfterEach
    void clean() {
        database.sql("delete from account").update();
        database.sql("delete from device").update();
        guard.reset();
    }

    private static String account(String name, String password) {
        return "{\"name\": \"" + name + "\", \"password\": \"" + password + "\"}";
    }

    private HttpResponse<String> send(String method, String path, String json, String... headers) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .method(method, json == null ? BodyPublishers.noBody() : BodyPublishers.ofString(json))
                .header("Content-Type", "application/json");
        if (headers.length > 0) {
            request.headers(headers);
        }
        return client.sendAsync(request.build(), BodyHandlers.ofString()).join();
    }

    private HttpResponse<String> post(String path, String json, String... headers) {
        return send("POST", path, json, headers);
    }

    private int devices(String cookie) {
        return send("GET", "/api/devices", null, "Cookie", cookie).statusCode();
    }

    /** Girişte verilen çerez, "NETWATCH=..." */
    private static String cookie(HttpResponse<String> answer) {
        assertThat(answer.statusCode()).as(answer.body()).isEqualTo(204);
        return answer.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
    }

    private static String field(HttpResponse<String> answer, String name) {
        return JsonPath.read(answer.body(), "$.fields." + name);
    }

    /** İstekler koddan bulunur: ileride eklenen ve kapatılması unutulan bir istek burada yakalanır. */
    @Test
    void girisYapmadanHicbirIstekYapilamaz() {
        post("/api/setup", OMER);
        List<String> open = List.of("POST /api/setup", "POST /api/login", "POST /api/logout");
        int tried = 0;
        for (var info : addresses.getHandlerMethods().keySet()) {
            for (String path : info.getPatternValues()) {
                for (RequestMethod method : info.getMethodsCondition().getMethods()) {
                    if (!path.startsWith("/api/") || open.contains(method + " " + path)) {
                        continue;
                    }
                    var answer = send(method.name(), path.replace("{id}", "1"), method == RequestMethod.GET ? null : PING);
                    assertThat(answer.statusCode()).as(method + " " + path).isEqualTo(401);
                    assertThat(answer.headers().firstValue("Set-Cookie")).isEmpty();
                    tried++;
                }
            }
        }
        assertThat(tried).isGreaterThanOrEqualTo(12);
        assertThat(database.sql("select count(*) from device").query(Integer.class).single()).isZero();
    }

    @Test
    void sayfaVeSaglikKontroluAcikGeriKalaniKapali() {
        assertThat(send("GET", "/actuator/health", null).statusCode()).isEqualTo(200);
        assertThat(send("GET", "/", null).statusCode()).isNotEqualTo(401);
        for (String path : List.of("/api/olmayan", "/actuator", "/actuator/env", "/baska", "/api/devices/", "/API/devices")) {
            assertThat(send("GET", path, null).statusCode()).as(path).isEqualTo(401);
        }
        for (String path : List.of("//api/devices", "/assets/../api/devices", "/api;a=b/devices", "/assets/%2e%2e/api/devices")) {
            assertThat(send("GET", path, null).statusCode()).as(path).isIn(400, 401, 404);
        }
        assertThat(devices("NETWATCH=uydurma")).isEqualTo(401);
    }

    @Test
    void ilkAcilistaKullaniciOlusturulurIkincisiAlinmaz(CapturedOutput log) {
        assertThat((boolean) JsonPath.read(send("GET", "/api/devices", null).body(), "$.setup")).isTrue();
        var created = post("/api/setup", OMER);
        assertThat(created.headers().firstValue("Set-Cookie").orElseThrow())
                .contains("HttpOnly")
                .contains("SameSite=Strict");
        assertThat(devices(cookie(created))).isEqualTo(200);
        assertThat((boolean) JsonPath.read(send("GET", "/api/devices", null).body(), "$.setup")).isFalse();

        var second = post("/api/setup", account("baskasi", "baska bir sifre"));
        assertThat(second.statusCode()).isEqualTo(409);
        assertThat(second.headers().firstValue("Set-Cookie")).isEmpty();
        assertThat(post("/api/login", account("baskasi", "baska bir sifre")).statusCode()).isEqualTo(401);
        assertThat(devices(cookie(post("/api/login", OMER)))).isEqualTo(200);

        String row = database.sql("select row_to_json(account)::text from account").query(String.class).single();
        assertThat(row).contains("$2a$").doesNotContain(PASSWORD);
        assertThat(log).doesNotContain(PASSWORD);
    }

    @Test
    void ayniAndaDeneyenlerdenYalnizBiriOlusturur() {
        List<CompletableFuture<Integer>> tries = IntStream.range(0, 8)
                .mapToObj(i -> CompletableFuture.supplyAsync(
                        () -> post("/api/setup", account("kisi" + i, PASSWORD)).statusCode()))
                .toList();
        assertThat(tries.stream().map(CompletableFuture::join)).containsOnlyOnce(204).containsOnly(204, 409);
    }

    @Test
    void kisaUzunVeBosBilgiKabulEdilmez() {
        assertThat(field(post("/api/setup", account(" ", PASSWORD)), "name")).isEqualTo("Kullanıcı adı yaz");
        assertThat(field(post("/api/setup", account("omer", "dokuzhane")), "password"))
                .isEqualTo("Şifre en az 10 karakter olmalı");
        assertThat(field(post("/api/setup", account("omer", "ş".repeat(37))), "password"))
                .isEqualTo("Şifre çok uzun");
        assertThat(field(post("/api/setup", "{\"name\": \"omer\"}"), "password"))
                .isEqualTo("Şifre en az 10 karakter olmalı");
        assertThat(field(post("/api/login", account("omer", "")), "password")).isEqualTo("Şifre yaz");

        String longest = "ş".repeat(36);
        cookie(post("/api/setup", account("omer", longest)));
        cookie(post("/api/login", account(" Omer ", longest)));
    }

    @Test
    void yanlisSifreVeYanlisAdAyniCevabiAlir() {
        post("/api/setup", OMER);
        for (String wrong : List.of(account("omer", "yanlis"), account("baskasi", PASSWORD))) {
            var answer = post("/api/login", wrong);
            assertThat(answer.statusCode()).isEqualTo(401);
            assertThat(field(answer, "password")).isEqualTo("Kullanıcı adı ya da şifre yanlış");
            assertThat(answer.headers().firstValue("Set-Cookie")).isEmpty();
        }
    }

    @Test
    void besYanlistanSonraDogruSifreDeBekletilirAcikOturumCalisir() {
        String session = cookie(post("/api/setup", OMER));
        for (int i = 0; i < LoginGuard.LIMIT; i++) {
            assertThat(post("/api/login", account("omer", "yanlis" + i)).statusCode()).isEqualTo(401);
        }
        var closed = post("/api/login", OMER);
        assertThat(closed.statusCode()).isEqualTo(429);
        assertThat((String) JsonPath.read(closed.body(), "$.detail")).contains("30 saniye");
        assertThat(devices(session)).isEqualTo(200);
    }

    @Test
    void cikistanSonraEskiCerezIseYaramaz() {
        String first = cookie(post("/api/setup", OMER));
        String second = cookie(post("/api/login", OMER));
        assertThat(post("/api/logout", null, "Cookie", first).statusCode()).isEqualTo(204);
        assertThat(devices(first)).isEqualTo(401);
        assertThat(devices(second)).isEqualTo(200); // öbür tarayıcıdaki oturum sürer
        assertThat(post("/api/logout", null).statusCode()).isEqualTo(204);
    }

    @Test
    void giristeOturumNumarasiYenilenir() {
        String before = cookie(post("/api/setup", OMER));
        String after = cookie(post("/api/login", OMER, "Cookie", before));
        assertThat(after).isNotEqualTo(before);
        assertThat(devices(before)).isEqualTo(401);
        assertThat(devices(after)).isEqualTo(200);
    }

    @Test
    void baskaSiteninIstegiCerezleDeKabulEdilmez() {
        String session = cookie(post("/api/setup", OMER));
        String own = "http://127.0.0.1:" + port;
        for (String[] foreign : new String[][] {
            {"Sec-Fetch-Site", "cross-site"},
            {"Sec-Fetch-Site", "same-site"}, // aynı bilgisayarda başka port
            {"Origin", "http://kotu.example"},
            {"Origin", "null"}
        }) {
            assertThat(post("/api/devices", PING, "Cookie", session, foreign[0], foreign[1]).statusCode())
                    .as(String.join(" ", foreign))
                    .isEqualTo(403);
            assertThat(post("/api/logout", null, "Cookie", session, foreign[0], foreign[1]).statusCode())
                    .isEqualTo(403);
        }
        assertThat(devices(session)).isEqualTo(200);
        assertThat(post("/api/devices", PING, "Cookie", session, "Origin", own).statusCode()).isEqualTo(201);
        assertThat(post("/api/login", OMER, "Sec-Fetch-Site", "same-origin").statusCode()).isEqualTo(204);
    }
}
