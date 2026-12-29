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
import dev.netwatch.FakeServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@DatabaseTest
class DeviceApiTest {

    @Autowired
    MockMvc http;

    @Autowired
    JdbcClient database;

    @Autowired
    DeviceService service;

    @BeforeEach
    void clean() {
        database.sql("delete from device").update();
    }

    private static String device(String name, String target) {
        return """
                {"name": "%s", "target": %s, "intervalSeconds": 30, "latencyWarnMs": null, "enabled": true}"""
                .formatted(name, target);
    }

    private static String tcp(int port) {
        return """
                {"address": "127.0.0.1", "protocol": "TCP", "port": %d, "timeoutMs": 500}""".formatted(port);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String json) throws Exception {
        return http.perform(request.contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private long create(String name, int port) throws Exception {
        String body = send(post("/api/devices"), device(name, tcp(port)))
                .andExpect(status().isCreated())
                .andReturn()
                .getResponse()
                .getContentAsString();
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private ResultActions check(long id) throws Exception {
        return http.perform(post("/api/devices/{id}/check", id)).andExpect(status().isOk());
    }

    private static ServerSocket listen(int port) throws IOException {
        return new ServerSocket(port, 50, InetAddress.getLoopbackAddress());
    }

    @Test
    void ekleDuzenleSil() throws Exception {
        long id = create("Santral", 80);
        http.perform(get("/api/devices"))
                .andExpect(jsonPath("$[0].name").value("Santral"))
                .andExpect(jsonPath("$[0].target.port").value(80))
                .andExpect(jsonPath("$[0].last").value(nullValue()));

        send(put("/api/devices/{id}", id), device("Santral 2", "{\"address\": \"10.0.0.5\", \"protocol\": \"MODBUS_TCP\"}"))
                .andExpect(jsonPath("$.name").value("Santral 2"))
                .andExpect(jsonPath("$.target.port").value(502))
                .andExpect(jsonPath("$.target.unitId").value(1));

        http.perform(delete("/api/devices/{id}", id)).andExpect(status().isNoContent());
        http.perform(delete("/api/devices/{id}", id)).andExpect(status().isNotFound());
        http.perform(get("/api/devices")).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void hataHangiAlandaysaOradaSoylenir() throws Exception {
        send(post("/api/devices"), device(" ", "{\"address\": \"192.168.1\", \"protocol\": \"TCP\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.name").value("Ad yaz"))
                .andExpect(jsonPath("$.fields.address").exists())
                .andExpect(jsonPath("$.fields.port").value("Port yaz"));
        send(post("/api/devices"), device("Santral", "{\"address\": \" \", \"protocol\": \"PING\"}"))
                .andExpect(jsonPath("$.fields.address").value("Adres yaz"));
    }

    @Test
    void okunamayanDegerDeAlanindaSoylenir() throws Exception {
        send(post("/api/check"), "{\"address\": \"10.0.0.5\", \"protocol\": \"TCP\", \"port\": 3000000000}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.port").value("Bu değer geçersiz ya da çok büyük"));
        send(post("/api/devices"), device("Santral", "{\"address\": \"10.0.0.5\", \"protocol\": \"PING\", \"timeoutMs\": 3000000000}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.timeoutMs").exists());
        send(post("/api/check"), "{")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.detail").value("İstek okunamadı"));
    }

    @Test
    void ayniAdIkinciKezKullanilamaz() throws Exception {
        create("Santral", 80);
        long other = create("Kamera", 81);
        send(post("/api/devices"), device("Santral", tcp(82))).andExpect(status().isConflict());
        send(put("/api/devices/{id}", other), device("Santral", tcp(81)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.fields.name").exists());
        send(put("/api/devices/{id}", other), device("Kamera", tcp(83))).andExpect(status().isOk());
    }

    @Test
    void cihazKapanirSebebiYazilirSonraDuzelir() throws Exception {
        ServerSocket server = listen(0);
        int port = server.getLocalPort();
        long id = create("Sunucu", port);
        check(id).andExpect(jsonPath("$.state").value("OK")).andExpect(jsonPath("$.last.latencyMs").isNumber());

        server.close();
        check(id).andExpect(jsonPath("$.state").value("OK")).andExpect(jsonPath("$.consecutiveFailures").value(1));
        check(id);
        check(id).andExpect(jsonPath("$.state").value("ERISILEMEZ"))
                .andExpect(jsonPath("$.last.reason").value("REFUSED"));

        try (ServerSocket again = listen(port)) {
            check(id).andExpect(jsonPath("$.state").value("DUZELDI"));
            check(id).andExpect(jsonPath("$.state").value("OK"));
        }
        http.perform(get("/api/devices/{id}/results", id))
                .andExpect(jsonPath("$.length()").value(6))
                .andExpect(jsonPath("$[0].reason").value(nullValue()))
                .andExpect(jsonPath("$[2].reason").value("REFUSED"));
    }

    @Test
    void adresDegisinceEskiDurumSilinirAdDegisinceSilinmez() throws Exception {
        try (ServerSocket server = listen(0)) {
            long id = create("Sunucu", server.getLocalPort());
            check(id);
            send(put("/api/devices/{id}", id), device("Yeni ad", tcp(server.getLocalPort())))
                    .andExpect(jsonPath("$.state").value("OK"));
            send(put("/api/devices/{id}", id), device("Yeni ad", tcp(1)))
                    .andExpect(jsonPath("$.state").value(nullValue()))
                    .andExpect(jsonPath("$.last").value(nullValue()));
        }
    }

    /** Panel buna bakıp "ayar yanlış" demez: ayar daha önce çalıştıysa sebep başkadır. */
    @Test
    void sonCevapSaatiYalnizcaAyarDegisinceSilinir() throws Exception {
        long id;
        int port;
        try (ServerSocket server = listen(0)) {
            port = server.getLocalPort();
            id = create("Sunucu", port);
            http.perform(get("/api/devices")).andExpect(jsonPath("$[0].lastAnsweredAt").value(nullValue()));
            check(id);
        }
        String answeredAt = JsonPath.read(
                http.perform(get("/api/devices")).andReturn().getResponse().getContentAsString(),
                "$[0].lastAnsweredAt");
        check(id);
        check(id);
        check(id)
                .andExpect(jsonPath("$.state").value("ERISILEMEZ"))
                .andExpect(jsonPath("$.lastAnsweredAt").value(answeredAt));

        // Bekleme süresi değişse de soru aynı yere gider
        send(put("/api/devices/{id}", id), device("Sunucu", tcp(port).replace(": 500", ": 900")))
                .andExpect(jsonPath("$.state").value(nullValue()))
                .andExpect(jsonPath("$.lastAnsweredAt").value(answeredAt));
        send(put("/api/devices/{id}", id), device("Sunucu", tcp(port + 1)))
                .andExpect(jsonPath("$.lastAnsweredAt").value(nullValue()));
    }

    /** Panel aynı sıralarda susan cihazları bu saate bakıp bir araya toplar. */
    @Test
    void ilkHataninSaatiSonrakiKopmayaKadarDurur() throws Exception {
        long id;
        int port;
        try (ServerSocket server = listen(0)) {
            port = server.getLocalPort();
            id = create("Sunucu", port);
            check(id).andExpect(jsonPath("$.firstFailedAt").value(nullValue()));
        }
        String failedAt = firstFailedAt(check(id));
        check(id).andExpect(jsonPath("$.firstFailedAt").value(failedAt));
        send(put("/api/devices/{id}", id), device("Sunucu", tcp(port).replace(": 500", ": 900")));
        check(id).andExpect(jsonPath("$.firstFailedAt").value(failedAt));

        try (ServerSocket again = listen(port)) {
            check(id)
                    .andExpect(jsonPath("$.last.reason").value(nullValue()))
                    .andExpect(jsonPath("$.firstFailedAt").value(failedAt));
        }
        assertThat(Instant.parse(firstFailedAt(check(id)))).isAfter(Instant.parse(failedAt));
        send(put("/api/devices/{id}", id), device("Sunucu", tcp(port + 1)))
                .andExpect(jsonPath("$.firstFailedAt").value(nullValue()));
    }

    private static String firstFailedAt(ResultActions checked) throws Exception {
        return JsonPath.read(checked.andReturn().getResponse().getContentAsString(), "$.firstFailedAt");
    }

    @Test
    void kaydetmedenDenenir() throws Exception {
        try (ServerSocket server = listen(0)) {
            send(post("/api/check"), tcp(server.getLocalPort()))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.reason").value(nullValue()));
        }
        assertThat(service.isEmpty()).isTrue();
    }

    @Test
    void otuzGundenEskiSonuclarSilinir() throws Exception {
        long id = create("Sunucu", 1);
        check(id);
        check(id);
        database.sql("update check_result set checked_at = ? where id = (select min(id) from check_result)")
                .param(java.sql.Timestamp.from(Instant.now().minusSeconds(31 * 86_400)))
                .update();
        assertThat(service.deleteResultsOlderThan(30)).isEqualTo(1);
        assertThat(service.lastResults(id, 10)).hasSize(1);
    }

    private static String read(int port, String point) {
        return """
                {"target": {"address": "127.0.0.1", "protocol": "MODBUS_TCP", "port": %d, "timeoutMs": 500}%s}"""
                .formatted(port, point);
    }

    @Test
    void erisimTamamsaDegerOkunur() throws Exception {
        String point = """
                , "modbus": {"registerType": "HOLDING_REGISTER", "registerAddress": 0, "format": "UINT16"}""";
        int port;
        try (FakeServer server = new FakeServer(FakeServer.modbus(3, 2, 0, 42))) {
            port = server.port();
            send(post("/api/read"), read(port, point))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.access.reason").value(nullValue()))
                    .andExpect(jsonPath("$.read.failure").value(nullValue()))
                    .andExpect(jsonPath("$.read.value").value("42"))
                    .andExpect(jsonPath("$.read.raw").value("002A"))
                    .andExpect(jsonPath("$.read.latencyMs").isNumber());
        }

        // Erişim yoksa okumaya geçilmez
        send(post("/api/read"), read(port, point))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.access.reason").value("REFUSED"))
                .andExpect(jsonPath("$.read").value(nullValue()));

        assertThat(database.sql("select count(*) from device").query(Integer.class).single())
                .isZero(); // okuma testi kaydetmez
    }

    /** Erişim, holding register 0'a bakar. Orası arızalıysa bile istenen yer okunabilir. */
    @Test
    void yoklananRegisterHataVerseDeIstenenYerOkunur() throws Exception {
        String point = """
                , "modbus": {"registerType": "INPUT_REGISTER", "registerAddress": 100}""";
        FakeServer.Behaviour device = socket -> {
            byte[] question = FakeServer.readQuestion(socket);
            int[] pdu = question[7] == 4 ? new int[] {4, 2, 0, 42} : new int[] {0x83, 4};
            socket.getOutputStream().write(FakeServer.frame(question[0], question[1], question[6], pdu));
        };
        try (FakeServer server = new FakeServer(device)) {
            send(post("/api/read"), read(server.port(), point))
                    .andExpect(jsonPath("$.access.reason").value(nullValue()))
                    .andExpect(jsonPath("$.read.value").value("42"));
        }
    }

    @Test
    void okunacakYerDogrulanir() throws Exception {
        send(post("/api/read"), read(502, ""))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.protocol").isNotEmpty());
        send(post("/api/read"), read(502, ", \"modbus\": {\"registerType\": \"COIL\", \"registerAddress\": 65536}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.registerAddress").value("Register adresi 0 ile 65535 arasında olmalı"));
        String numbers = """
                , "scale": 0, "offset": 0.0000000001,
                 "modbus": {"registerType": "COIL", "registerAddress": 1}""";
        send(post("/api/read"), read(502, numbers))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.scale").value("Çarpan 0 olamaz"))
                .andExpect(jsonPath("$.fields.offset").value("Eklenecek sayı çok uzun"));
        send(
                        post("/api/read"),
                        """
                        {"target": {"address": "127.0.0.1", "protocol": "SNMP_V2C"}, "snmp": {"oid": "sysDescr"}}""")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fields.oid").isNotEmpty());
    }
}
