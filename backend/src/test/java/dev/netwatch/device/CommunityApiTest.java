package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import dev.netwatch.DatabaseTest;
import dev.netwatch.FakeAgent;
import java.io.IOException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.snmp4j.smi.Integer32;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/** Kayıtlı community hiçbir yerden okunamaz ama cihaz onunla çalışmaya devam eder. */
@DatabaseTest
@ExtendWith(OutputCaptureExtension.class)
class CommunityApiTest {

    private static final String SECRET = "cok-gizli-ad";
    private static final String OID = ", \"snmp\": {\"oid\": \"1.3.6.1.2.1.2.1.0\"}";

    @Autowired
    MockMvc http;

    @Autowired
    JdbcClient database;

    private FakeAgent agent;

    @BeforeEach
    void start() throws IOException {
        database.sql("delete from device").update();
        agent = new FakeAgent(SECRET, response -> response.get(0).setVariable(new Integer32(24)));
    }

    @AfterEach
    void stop() throws IOException {
        agent.close();
    }

    /** community null ise alan hiç yollanmaz, panel de öyle yapar. */
    private static String target(int port, String community) {
        return """
                {"address": "127.0.0.1", "protocol": "SNMP_V2C", "port": %d, "timeoutMs": 300%s}"""
                .formatted(port, community == null ? "" : ", \"community\": \"" + community + "\"");
    }

    private static String device(String name, String target) {
        return """
                {"name": "%s", "target": %s, "intervalSeconds": 30, "enabled": true}""".formatted(name, target);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String json) throws Exception {
        return http.perform(request.contentType(MediaType.APPLICATION_JSON).content(json));
    }

    private static String body(ResultActions answer) throws Exception {
        return answer.andReturn().getResponse().getContentAsString();
    }

    private long create() throws Exception {
        String body = body(send(post("/api/devices"), device("Anahtar", target(agent.port(), SECRET)))
                .andExpect(status().isCreated()));
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    private ResultActions check(long id) throws Exception {
        return http.perform(post("/api/devices/{id}/check", id)).andExpect(status().isOk());
    }

    private String stored() {
        return database.sql("select community from device").query(String.class).single();
    }

    @Test
    void hicbirCevaptaVeritabanindaVeKayittaGorunmez(CapturedOutput log) throws Exception {
        String created = body(send(post("/api/devices"), device("Anahtar", target(agent.port(), SECRET))));
        long id = ((Number) JsonPath.read(created, "$.id")).longValue();
        String all = created
                + body(send(put("/api/devices/{id}", id), device("Yeni ad", target(agent.port(), SECRET))))
                + body(check(id))
                + body(http.perform(get("/api/devices")))
                + body(http.perform(get("/api/devices/{id}/results", id)))
                + body(send(post("/api/check"), target(agent.port(), SECRET)))
                + body(send(post("/api/devices"), device("Yeni ad", target(agent.port(), SECRET)))) // ad dolu
                + body(send(post("/api/check"), target(agent.port(), SECRET.repeat(10)))) // çok uzun
                + database.sql("select row_to_json(device)::text from device").query(String.class).single()
                + log;
        assertThat(all).contains("Yeni ad").doesNotContain(SECRET).doesNotContain("\"community\":null");
    }

    @Test
    void yazilmadanDuzenlenenCihazEskisiyleCalisir() throws Exception {
        long id = create();
        check(id).andExpect(jsonPath("$.state").value("OK"));
        for (String empty : new String[] {null, "", " "}) {
            send(put("/api/devices/{id}", id), device("Yeni ad", target(agent.port(), empty)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.name").value("Yeni ad"))
                    .andExpect(jsonPath("$.state").value("OK")); // ayar değişmedi, durum da silinmez
        }
        check(id).andExpect(jsonPath("$.last.reason").value(nullValue()));
    }

    @Test
    void yazilanCommunityEskisininYerineGecer() throws Exception {
        long id = create();
        send(put("/api/devices/{id}", id), device("Anahtar", target(agent.port(), "yanlis")))
                .andExpect(status().isOk());
        check(id).andExpect(jsonPath("$.last.reason").value("TIMEOUT"));
        send(put("/api/devices/{id}", id), device("Anahtar", target(agent.port(), SECRET)));
        check(id).andExpect(jsonPath("$.last.reason").value(nullValue()));
    }

    @Test
    void denemeVeOkumaTestiKayitliyiKullanir() throws Exception {
        long id = create();
        String saved = target(agent.port(), null);
        send(post("/api/check?deviceId={id}", id), saved).andExpect(jsonPath("$.reason").value(nullValue()));
        send(post("/api/read?deviceId={id}", id), "{\"target\": " + saved + OID + "}")
                .andExpect(jsonPath("$.read.value").value("24"));

        // Hangi cihaz olduğu söylenmezse kayıtlısı kullanılmaz, "public" denenir
        send(post("/api/check"), saved).andExpect(jsonPath("$.reason").value("TIMEOUT"));
        send(post("/api/check?deviceId={id}", id + 1), saved).andExpect(status().isNotFound());
    }

    /** Yoksa cihazın adresini kendi bilgisayarı yapan biri parolayı gelen sorudan okurdu. */
    @Test
    void kayitliCommunityBaskaAdreseYollanmaz() throws Exception {
        long id = create();
        String before = stored();
        try (FakeAgent stranger = new FakeAgent(SECRET, response -> {})) {
            String elsewhere = target(stranger.port(), null);
            String otherName = target(agent.port(), null).replace("127.0.0.1", "localhost");
            for (String target : new String[] {elsewhere, otherName}) {
                for (ResultActions answer : new ResultActions[] {
                    send(put("/api/devices/{id}", id), device("Anahtar", target)),
                    send(post("/api/check?deviceId={id}", id), target),
                    send(post("/api/read?deviceId={id}", id), "{\"target\": " + target + OID + "}")
                }) {
                    answer.andExpect(status().isBadRequest())
                            .andExpect(jsonPath("$.fields.community")
                                    .value("Adres ya da port değişti, community'yi yeniden yaz"));
                }
            }
            assertThat(stranger.questions()).isZero();
            assertThat(stored()).isEqualTo(before);

            send(put("/api/devices/{id}", id), device("Anahtar", target(stranger.port(), SECRET)))
                    .andExpect(status().isOk());
        }
    }

    @Test
    void anahtarDegisinceSebebiSoylenirVeKayitKaybolmaz() throws Exception {
        long id = create();
        String good = stored();
        String unreadable = "A".repeat(good.length() - 4) + "AAAA";
        database.sql("update device set community = ?").param(unreadable).update();

        http.perform(get("/api/devices")).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1));
        check(id);
        check(id);
        check(id)
                .andExpect(jsonPath("$.last.reason").value("COMMUNITY_UNREADABLE"))
                .andExpect(jsonPath("$.state").value("ERISILEMEZ")) // sessizce izlenmez kalmasın
                .andExpect(jsonPath("$.firstFailedAt").value(nullValue()));
        send(put("/api/devices/{id}", id), device("Yeni ad", target(agent.port(), null)))
                .andExpect(status().isOk());
        assertThat(agent.questions()).isZero();
        assertThat(stored()).isEqualTo(unreadable); // eski anahtar geri gelirse yine açılır

        send(put("/api/devices/{id}", id), device("Yeni ad", target(agent.port(), SECRET)));
        check(id).andExpect(jsonPath("$.last.reason").value(nullValue()));
    }

    @Test
    void protokolSnmpOlmaktanCikincaSilinir() throws Exception {
        long id = create();
        send(put("/api/devices/{id}", id), device("Anahtar", "{\"address\": \"127.0.0.1\", \"protocol\": \"PING\"}"))
                .andExpect(status().isOk());
        assertThat(database.sql("select count(community) from device").query(Integer.class).single())
                .isZero();
    }
}
