package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.netwatch.DatabaseTest;
import dev.netwatch.FakeAgent;
import dev.netwatch.FakeServer;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.snmp4j.smi.Integer32;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.support.TransactionTemplate;

@DatabaseTest
class DeviceModelApiTest {

    private static final String TEMPERATURE = """
            {"name": "Sıcaklık", "unit": "°C", "scale": 0.1,
             "modbus": {"registerType": "HOLDING_REGISTER", "registerAddress": 7, "format": "INT16"}}""";
    private static final String MISSING = """
            {"name": "Nem", "modbus": {"registerType": "HOLDING_REGISTER", "registerAddress": 8}}""";
    private static final String UPTIME = """
            {"name": "Port", "snmp": {"oid": ".1.3.6.1.2.1.2.1.0"}}""";

    @Autowired
    MockMvc http;

    @Autowired
    JdbcClient database;

    @Autowired
    TransactionTemplate transaction;

    @BeforeEach
    void clean() {
        database.sql("delete from device").update();
        database.sql("delete from device_model").update();
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String json) throws Exception {
        return http.perform(request.contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String model(String name, String kind, String... points) {
        return """
                {"name": "%s", "kind": "%s", "points": [%s]}""".formatted(name, kind, String.join(",", points));
    }

    private static String device(String name, String protocol, int port, Long modelId) {
        return device(name, protocol, port, modelId, 500, true);
    }

    private static String device(
            String name, String protocol, int port, Long modelId, int timeoutMs, boolean enabled) {
        return """
                {"name": "%s", "target": {"address": "127.0.0.1", "protocol": "%s", "port": %d, "timeoutMs": %d},
                 "modelId": %s, "intervalSeconds": 30, "enabled": %s}"""
                .formatted(name, protocol, port, timeoutMs, modelId, enabled);
    }

    private long create(String path, String json) throws Exception {
        String body = send(post(path), json)
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString();
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private ResultActions check(long id) throws Exception {
        return http.perform(post("/api/devices/{id}/check", id)).andExpect(status().isOk());
    }

    /** 7 numaralı register'da 222 var, 8 numaralı register yok. Bağlantı açık kalır. */
    private static FakeServer sensor() throws Exception {
        return new FakeServer(socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                int[] pdu = question[9] == 8 ? new int[] {0x83, 2} : new int[] {3, 2, 0, 222};
                socket.getOutputStream().write(FakeServer.frame(question[0], question[1], question[6], pdu));
            }
        });
    }

    @Test
    void ekleDuzenleSil() throws Exception {
        long id = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE, MISSING));
        http.perform(get("/api/models"))
                .andExpect(jsonPath("$[0].name").value("Sensör"))
                .andExpect(jsonPath("$[0].points.length()").value(2))
                .andExpect(jsonPath("$[0].points[0].name").value("Sıcaklık"))
                .andExpect(jsonPath("$[0].points[0].scale").value(0.1))
                .andExpect(jsonPath("$[0].points[0].modbus.registerAddress").value(7))
                .andExpect(jsonPath("$[0].points[0].snmp").value(nullValue()))
                .andExpect(jsonPath("$[0].points[0].offset").value(0))
                .andExpect(jsonPath("$[0].points[0].modbus.order").value(nullValue()))
                .andExpect(jsonPath("$[0].points[1].scale").value(1))
                .andExpect(jsonPath("$[0].points[1].modbus.format").value("UINT16"));

        send(put("/api/models/{id}", id), model("Anahtar", "SNMP", UPTIME))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Anahtar"))
                .andExpect(jsonPath("$.points.length()").value(1))
                .andExpect(jsonPath("$.points[0].snmp.oid").value("1.3.6.1.2.1.2.1.0"));

        http.perform(delete("/api/models/{id}", id)).andExpect(status().isNoContent());
        http.perform(delete("/api/models/{id}", id))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.detail").value("Model bulunamadı, silinmiş olabilir"));
        assertThat(database.sql("select count(*) from model_point").query(Integer.class).single())
                .isZero();
    }

    @Test
    void hataHangiSatirdaysaOradaSoylenir() throws Exception {
        String wrong = """
                {"name": " ", "scale": 0, "offset": 1234567890,
                 "modbus": {"registerType": "COIL", "registerAddress": 70000}}""";
        send(post("/api/models"), model("", "MODBUS", TEMPERATURE, wrong))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.name").value("Ad yaz"))
                .andExpect(jsonPath("$.fields['points[1].name']").value("Ad yaz"))
                .andExpect(jsonPath("$.fields['points[1].scale']").value("Çarpan 0 olamaz"))
                .andExpect(jsonPath("$.fields['points[1].offset']").value("Eklenecek sayı çok uzun"))
                .andExpect(jsonPath("$.fields['points[1].registerAddress']").isNotEmpty())
                .andExpect(jsonPath("$.fields['points[0].name']").doesNotExist());
        send(post("/api/models"), model("Anahtar", "SNMP", "{\"name\": \"Ad\", \"snmp\": {\"oid\": \"sysName\"}}"))
                .andExpect(jsonPath("$.fields['points[0].oid']").isNotEmpty());
        send(post("/api/models"), model("Boş", "MODBUS"))
                .andExpect(jsonPath("$.fields.points").value("En az bir değer ekle"));
        send(post("/api/models"), model("Karışık", "SNMP", TEMPERATURE))
                .andExpect(jsonPath("$.fields.points").value("Modbus modelinde register, SNMP modelinde OID yaz"));
        create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        send(post("/api/models"), model("Sensör", "MODBUS", TEMPERATURE))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.fields.name").value("Bu adda bir model var"));
    }

    @Test
    void cihazModelininDegerleriniOkur() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE, MISSING));
        long id;
        try (FakeServer server = sensor()) {
            id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            http.perform(get("/api/devices"))
                    .andExpect(jsonPath("$[0].modelId").value(model))
                    .andExpect(jsonPath("$[0].values").value(nullValue()));
            check(id)
                    .andExpect(jsonPath("$.state").value("OK"))
                    .andExpect(jsonPath("$.values[0].name").value("Sıcaklık"))
                    .andExpect(jsonPath("$.values[0].value").value("22.2"))
                    .andExpect(jsonPath("$.values[0].unit").value("°C"))
                    .andExpect(jsonPath("$.values[1].value").value(nullValue()))
                    .andExpect(jsonPath("$.values[1].failure").value("NO_SUCH_POINT"))
                    .andExpect(jsonPath("$.valuesReadAt").isNotEmpty());
        }
        // Cihaz kapandı: son okunan değerler saatiyle birlikte kalır
        check(id)
                .andExpect(jsonPath("$.last.reason").value("REFUSED"))
                .andExpect(jsonPath("$.values[0].value").value("22.2"));
        http.perform(get("/api/devices")).andExpect(jsonPath("$[0].values[0].value").value("22.2"));
    }

    @Test
    void modelDegisinceEskiDegerlerSilinirAdiDegisinceSilinmez() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        try (FakeServer server = sensor()) {
            long id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            check(id);
            send(put("/api/models/{id}", model), model("Yeni ad", "MODBUS", TEMPERATURE)).andExpect(status().isOk());
            http.perform(get("/api/devices")).andExpect(jsonPath("$[0].values[0].value").value("22.2"));

            send(put("/api/models/{id}", model), model("Yeni ad", "MODBUS", MISSING)).andExpect(status().isOk());
            http.perform(get("/api/devices"))
                    .andExpect(jsonPath("$[0].values").value(nullValue()))
                    .andExpect(jsonPath("$[0].state").value("OK"));
            check(id).andExpect(jsonPath("$.values[0].name").value("Nem"));

            // Modeli kaldırılan cihazın değeri de kalmaz, erişim durumu kalır
            send(put("/api/devices/{id}", id), device("Kazan", "MODBUS_TCP", server.port(), null))
                    .andExpect(jsonPath("$.values").value(nullValue()))
                    .andExpect(jsonPath("$.state").value("OK"));
            check(id).andExpect(jsonPath("$.values").value(nullValue()));
        }
    }

    /** 7 ve 8 numaralı register'larda 1234,5 (FLOAT32) düşük yarısı önde durur: 5000 449A */
    private static FakeServer swappedMeter() throws Exception {
        return new FakeServer(socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                int[] pdu = question[11] == 2 ? new int[] {3, 4, 0x50, 0, 0x44, 0x9A} : new int[] {3, 2, 0, 1};
                socket.getOutputStream().write(FakeServer.frame(question[0], question[1], question[6], pdu));
            }
        });
    }

    private static String power(String order, String numbers) {
        return """
                {"name": "Güç", %s "modbus": {"registerType": "HOLDING_REGISTER", "registerAddress": 7,
                 "format": "FLOAT32", "order": %s}}""".formatted(numbers, order);
    }

    @Test
    void sirasiYazilmayan32BitlikDegerAbcdOkunur() throws Exception {
        long model = create("/api/models", model("Sayaç", "MODBUS", power("null", "")));
        http.perform(get("/api/models"))
                .andExpect(jsonPath("$[0].points[0].offset").value(0))
                .andExpect(jsonPath("$[0].points[0].modbus.order").value("ABCD"));
        send(post("/api/models"), model("Yanlış", "MODBUS", power("\"ACBD\"", "")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.order").isNotEmpty());
        // Ekrandan aynen geri gelen eski model yeniden okunmaz
        try (FakeServer server = swappedMeter()) {
            check(create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model)));
            send(put("/api/models/{id}", model), model("Sayaç", "MODBUS", power("\"ABCD\"", "\"offset\": 0,")))
                    .andExpect(status().isOk());
            http.perform(get("/api/devices")).andExpect(jsonPath("$[0].values").isNotEmpty());
        }
    }

    /** Sıra, çarpan ve ekleme okuma testinde ve düzenli okumada aynı sonucu verir. */
    @Test
    void siraVeEklemeTestteVeDuzenliOkumadaAynidir() throws Exception {
        String numbers = "\"scale\": 0.1, \"offset\": -100.45,";
        long model = create("/api/models", model("Sayaç", "MODBUS", power("\"ABCD\"", numbers)));
        try (FakeServer server = swappedMeter()) {
            long id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            String wrong = JsonPath.read(
                    check(id).andReturn().getResponse().getContentAsString(), "$.values[0].value");
            assertThat(wrong).startsWith("860"); // 1234,5 yerine 8,6 milyar okundu

            // Yalnızca sıra değişti: eski değer kalmaz
            send(put("/api/models/{id}", model), model("Sayaç", "MODBUS", power("\"CDAB\"", numbers)))
                    .andExpect(jsonPath("$.points[0].modbus.order").value("CDAB"))
                    .andExpect(jsonPath("$.points[0].offset").value(-100.45));
            http.perform(get("/api/devices")).andExpect(jsonPath("$[0].values").value(nullValue()));
            check(id).andExpect(jsonPath("$.values[0].value").value("23"));

            // Yalnızca ekleme değişti
            send(put("/api/models/{id}", model), model("Sayaç", "MODBUS", power("\"CDAB\"", "\"scale\": 0.1,")))
                    .andExpect(status().isOk());
            http.perform(get("/api/devices")).andExpect(jsonPath("$[0].values").value(nullValue()));
            check(id).andExpect(jsonPath("$.values[0].value").value("123.45"));

            String test = """
                    {"target": {"address": "127.0.0.1", "protocol": "MODBUS_TCP", "port": %d, "timeoutMs": 500}, %s
                     "modbus": {"registerType": "HOLDING_REGISTER", "registerAddress": 7, "format": "FLOAT32",
                      "order": "CDAB"}}""";
            send(post("/api/read"), test.formatted(server.port(), numbers))
                    .andExpect(jsonPath("$.computed").value("23"))
                    .andExpect(jsonPath("$.read.value").value("1234.5"))
                    .andExpect(jsonPath("$.read.raw").value("5000 449A"));
            send(post("/api/read"), test.formatted(server.port(), ""))
                    .andExpect(jsonPath("$.computed").value(nullValue()))
                    .andExpect(jsonPath("$.read.value").value("1234.5"));
        }
    }

    @Test
    void okurkenSusanCihazinSonDegerleriKalir() throws Exception {
        AtomicBoolean dying = new AtomicBoolean();
        AtomicInteger answersLeft = new AtomicInteger();
        FakeServer.Behaviour device = socket -> {
            while (!dying.get() || answersLeft.getAndDecrement() > 0) {
                byte[] question = FakeServer.readQuestion(socket);
                socket.getOutputStream()
                        .write(FakeServer.frame(question[0], question[1], question[6], 3, 2, 0, 222));
            }
            Thread.sleep(600); // bağlantı açık ama cevap yok
        };
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        try (FakeServer server = new FakeServer(device)) {
            long id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            String readAt = JsonPath.read(
                    check(id).andReturn().getResponse().getContentAsString(), "$.valuesReadAt");

            answersLeft.set(1); // yalnızca erişim sorusuna cevap verir
            dying.set(true);
            check(id)
                    .andExpect(jsonPath("$.last.reason").value("NO_RESPONSE"))
                    .andExpect(jsonPath("$.consecutiveFailures").value(1))
                    .andExpect(jsonPath("$.values[0].value").value("22.2"))
                    .andExpect(jsonPath("$.valuesReadAt").value(readAt));
        }
    }

    /** Cihaz ayakta, yalnızca bu register'a susuyor: eski değer gösterilip hata saklanmaz. */
    @Test
    void ayaktaykenOkunamayanDegerinHatasiYazilir() throws Exception {
        FakeServer.Behaviour device = socket -> {
            byte[] question = FakeServer.readQuestion(socket);
            if (question[9] == 0) {
                socket.getOutputStream()
                        .write(FakeServer.frame(question[0], question[1], question[6], 3, 2, 0, 1));
            } else {
                Thread.sleep(600);
            }
        };
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        try (FakeServer server = new FakeServer(device)) {
            long id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            check(id)
                    .andExpect(jsonPath("$.state").value("OK"))
                    .andExpect(jsonPath("$.values[0].failure").value("NO_ANSWER"));
        }
    }

    /** Bir değerin cevabı hattı uzun süre tutuyor. Öbürleri okunduysa cihaz çalışıyordur. */
    @Test
    void hattiTikayanDegerCihaziSusmusGostermez() throws Exception {
        FakeServer.Behaviour device = socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                if (question[9] == 8) {
                    Thread.sleep(1500); // bekleme süresinin üç katı
                }
                socket.getOutputStream()
                        .write(FakeServer.frame(question[0], question[1], question[6], 3, 2, 0, 222));
            }
        };
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE, MISSING));
        try (FakeServer server = new FakeServer(device)) {
            long id = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            check(id)
                    .andExpect(jsonPath("$.state").value("OK"))
                    .andExpect(jsonPath("$.values[0].value").value("22.2"))
                    .andExpect(jsonPath("$.values[1].failure").value("NO_ANSWER"));
        }
    }

    /** @param reading değerlerin okunması başlayınca haber verir */
    private static FakeServer.Behaviour slowSensor(CountDownLatch reading) {
        return socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                if (question[9] == 7) {
                    reading.countDown();
                    Thread.sleep(300);
                }
                socket.getOutputStream()
                        .write(FakeServer.frame(question[0], question[1], question[6], 3, 2, 0, 222));
            }
        };
    }

    /** Sahte cihaz bağlantılara sırayla bakar. Uzun okuma sürerken sorulan öbür kayıt da çalışıyordur. */
    @Test
    void siradaBekletilenKayitSusmusGorunmez() throws Exception {
        CountDownLatch reading = new CountDownLatch(1);
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE, TEMPERATURE, TEMPERATURE));
        try (FakeServer server = new FakeServer(slowSensor(reading))) {
            long slow = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            long other = create("/api/devices", device("Pompa", "MODBUS_TCP", server.port(), null));
            CompletableFuture<Void> round = CompletableFuture.runAsync(() -> {
                try {
                    check(slow).andExpect(jsonPath("$.values[2].value").value("22.2"));
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();
            check(other).andExpect(jsonPath("$.state").value("OK"));
            round.get(10, TimeUnit.SECONDS);
        }
    }

    /** Kaydetmeden deneme de sırada bekletilebilir: çalışan Slave ID "cevap yok" görünmesin. */
    @Test
    void siradaBekletilenDenemeSusmusGorunmez() throws Exception {
        CountDownLatch reading = new CountDownLatch(1);
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE, TEMPERATURE, TEMPERATURE));
        try (FakeServer server = new FakeServer(slowSensor(reading))) {
            long slow = create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), model));
            CompletableFuture<Void> round = CompletableFuture.runAsync(() -> {
                try {
                    check(slow);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            });
            assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();
            send(post("/api/check"), """
                            {"address": "127.0.0.1", "protocol": "MODBUS_TCP", "port": %d, "unitId": 2, "timeoutMs": 500}"""
                                    .formatted(server.port()))
                    .andExpect(jsonPath("$.reason").value(nullValue()));
            round.get(10, TimeUnit.SECONDS);
        }
    }

    /** Erişim register 0'a bakar. Orası arızalı olsa da modelin değeri okunuyorsa cihaz çalışıyordur. */
    @Test
    void yoklananRegisterHataVerseDeModelOkunur() throws Exception {
        FakeServer.Behaviour device = socket -> {
            while (true) {
                byte[] question = FakeServer.readQuestion(socket);
                int[] pdu = question[9] == 7 ? new int[] {3, 2, 0, 222} : new int[] {0x83, 4};
                socket.getOutputStream().write(FakeServer.frame(question[0], question[1], question[6], pdu));
            }
        };
        long readable = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        long broken = create("/api/models", model("Bozuk", "MODBUS", MISSING));
        try (FakeServer server = new FakeServer(device)) {
            check(create("/api/devices", device("Kazan", "MODBUS_TCP", server.port(), readable)))
                    .andExpect(jsonPath("$.state").value("OK"))
                    .andExpect(jsonPath("$.last.latencyMs").isNumber())
                    .andExpect(jsonPath("$.values[0].value").value("22.2"));
            check(create("/api/devices", device("Pompa", "MODBUS_TCP", server.port(), broken)))
                    .andExpect(jsonPath("$.last.reason").value("DEVICE_ERROR"))
                    .andExpect(jsonPath("$.lastAnsweredAt").isNotEmpty())
                    .andExpect(jsonPath("$.values").value(nullValue()));
        }
    }

    @Test
    void susanCihazinDegerleriYalnizcaOkunanYerDegisinceSilinir() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        long id;
        int port;
        try (FakeServer server = sensor()) {
            port = server.port();
            id = create("/api/devices", device("Kazan", "MODBUS_TCP", port, model));
            check(id);
        }
        send(put("/api/devices/{id}", id), device("Kazan", "MODBUS_TCP", port, model, 900, true))
                .andExpect(jsonPath("$.last").value(nullValue()))
                .andExpect(jsonPath("$.values[0].value").value("22.2"));
        send(put("/api/devices/{id}", id), device("Kazan", "MODBUS_TCP", port, model, 900, false))
                .andExpect(jsonPath("$.values[0].value").value("22.2"))
                .andExpect(jsonPath("$.valuesReadAt").isNotEmpty());

        String renamed = TEMPERATURE.replace("Sıcaklık", "Kazan sıcaklığı").replace("°C", "C");
        send(put("/api/models/{id}", model), model("Sensör", "MODBUS", renamed)).andExpect(status().isOk());
        http.perform(get("/api/devices"))
                .andExpect(jsonPath("$[0].values[0].name").value("Kazan sıcaklığı"))
                .andExpect(jsonPath("$[0].values[0].unit").value("C"))
                .andExpect(jsonPath("$[0].values[0].value").value("22.2"));

        send(put("/api/devices/{id}", id), device("Kazan", "MODBUS_TCP", port + 1, model))
                .andExpect(jsonPath("$.values").value(nullValue()))
                .andExpect(jsonPath("$.valuesReadAt").value(nullValue()));
    }

    /** İki pencereden aynı anda kaydedilen model ya birinin ya öbürünün listesidir, karışımı değil. */
    @Test
    void ayniAndaIkiKayitKarismaz() throws Exception {
        String a = TEMPERATURE;
        String b = MISSING;
        String c = TEMPERATURE.replace("Sıcaklık", "Güç");
        String d = MISSING.replace("Nem", "Frekans");
        for (int round = 0; round < 15; round++) {
            long id = create("/api/models", model("Sensör " + round, "MODBUS", a, b, c));
            String left = model("Sensör " + round, "MODBUS", b, c, d);
            String right = model("Sensör " + round, "MODBUS", d, b, c, a);
            List<CompletableFuture<Void>> saves = List.of(left, right).stream()
                    .map(json -> CompletableFuture.runAsync(() -> {
                        try {
                            send(put("/api/models/{id}", id), json).andExpect(status().isOk());
                        } catch (Exception e) {
                            throw new IllegalStateException(e);
                        }
                    }))
                    .toList();
            for (CompletableFuture<Void> save : saves) {
                save.get(10, TimeUnit.SECONDS);
            }
            List<String> names = database.sql("select name from model_point where model_id = ? order by position")
                    .param(id)
                    .query(String.class)
                    .list();
            assertThat(names)
                    .isIn(List.of("Nem", "Güç", "Frekans"), List.of("Frekans", "Nem", "Güç", "Sıcaklık"));
        }
    }

    private int sessions(String condition) {
        return database.sql("select count(*) from pg_stat_activity where datname = current_database() and " + condition)
                .query(Integer.class)
                .single();
    }

    @Test
    void silinenModelleAyniAndaEklenenCihazSunucuHatasiVermez() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        CountDownLatch deviceWaits = new CountDownLatch(1);
        CompletableFuture<Void> deletion = CompletableFuture.runAsync(() -> transaction.executeWithoutResult(status -> {
            database.sql("delete from model_point").update();
            database.sql("delete from device_model").update();
            try {
                deviceWaits.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }));
        Awaitility.await().atMost(Duration.ofSeconds(5)).until(() -> sessions("state = 'idle in transaction'") > 0);
        CompletableFuture<Integer> creation = CompletableFuture.supplyAsync(() -> {
            try {
                return send(post("/api/devices"), device("Kazan", "MODBUS_TCP", 502, model))
                        .andExpect(jsonPath("$.detail").value("Aynı anda başka bir değişiklik yapıldı, yeniden dene"))
                        .andReturn()
                        .getResponse()
                        .getStatus();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        Awaitility.await().atMost(Duration.ofSeconds(5)).until(() -> sessions("wait_event_type = 'Lock'") > 0);
        deviceWaits.countDown();
        deletion.get(10, TimeUnit.SECONDS);
        assertThat(creation.get(10, TimeUnit.SECONDS)).isEqualTo(409);
    }

    @Test
    void kullanilanModelSilinmezProtokoluDegismez() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        long id = create("/api/devices", device("Kazan", "MODBUS_TCP", 502, model));
        http.perform(delete("/api/models/{id}", model))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.detail").value("Bu modeli 1 cihaz kullanıyor. Önce onların modelini değiştir."));
        send(put("/api/models/{id}", model), model("Sensör", "SNMP", UPTIME))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.kind").isNotEmpty());

        http.perform(delete("/api/devices/{id}", id));
        http.perform(delete("/api/models/{id}", model)).andExpect(status().isNoContent());
    }

    @Test
    void modelCihazinProtokoluneUymali() throws Exception {
        long model = create("/api/models", model("Sensör", "MODBUS", TEMPERATURE));
        send(post("/api/devices"), device("Anahtar", "SNMP_V2C", 161, model))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.modelId").value("Bu model başka bir protokol için"));
        send(post("/api/devices"), device("Kamera", "PING", 1, model)).andExpect(status().isBadRequest());
        send(post("/api/devices"), device("Kazan", "MODBUS_TCP", 502, model + 1))
                .andExpect(jsonPath("$.fields.modelId").value("Bu model artık yok, başkasını seç"));
    }

    /** Aynı modeli SNMP v1 ve v2c konuşan cihazlar birlikte kullanabilir. */
    @Test
    void snmpModeliIkiSurumdeDeOkunur() throws Exception {
        long model = create("/api/models", model("Anahtar", "SNMP", UPTIME));
        try (FakeAgent agent = new FakeAgent(response -> response.get(0).setVariable(new Integer32(24)))) {
            for (String protocol : new String[] {"SNMP_V1", "SNMP_V2C"}) {
                long id = create("/api/devices", device(protocol, protocol, agent.port(), model));
                check(id).andExpect(jsonPath("$.values[0].value").value("24"));
            }
        }
    }
}
