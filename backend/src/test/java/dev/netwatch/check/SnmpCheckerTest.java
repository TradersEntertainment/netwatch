package dev.netwatch.check;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.FakeAgent;
import java.io.IOException;
import java.net.InetAddress;
import java.time.Duration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.snmp4j.smi.Null;
import org.snmp4j.smi.TimeTicks;
import org.snmp4j.smi.Variable;

class SnmpCheckerTest {

    private Variable answer = new TimeTicks(12345);
    private FakeAgent agent;
    private SnmpClient client;

    @BeforeEach
    void start() throws IOException {
        agent = new FakeAgent(response -> response.get(0).setVariable(answer));
        client = new SnmpClient();
    }

    @AfterEach
    void stop() throws IOException {
        client.close();
        agent.close();
    }

    private CheckOutcome check(String community) throws IOException {
        return check(Protocol.SNMP_V2C, community);
    }

    private CheckOutcome check(Protocol version, String community) throws IOException {
        CheckTarget target = new CheckTarget(
                "127.0.0.1", version, agent.port(), null, community, Duration.ofMillis(300));
        return new SnmpChecker(client).check(InetAddress.getLoopbackAddress(), target);
    }

    @Test
    void cevapVerenCihaz() throws IOException {
        CheckOutcome outcome = check("public");
        assertThat(outcome.reason()).isNull();
        assertThat(outcome.latencyMs()).isPositive();
    }

    /** Yanlış sürümle sorulan cihaz susar. Port yoklaması da aynı sürümle yapılmalı. */
    @ParameterizedTest
    @CsvSource({"SNMP_V1, 0", "SNMP_V2C, 1"})
    void cihazinSurumuyleSorulur(Protocol protocol, int version) throws IOException {
        assertThat(check(protocol, "public").reachable()).isTrue();
        assertThat(agent.version()).isEqualTo(version);
        assertThat(check(protocol, "yanlis").reason()).isEqualTo(Reason.TIMEOUT);
        assertThat(agent.version()).isEqualTo(version);
    }

    @Test
    void sorulaniBilmeyenCihazDaErisilebilir() throws IOException {
        answer = Null.noSuchObject;
        assertThat(check("public").reachable()).isTrue();
    }

    @Test
    void yanlisCommunityCevapsizKalir() throws IOException {
        assertThat(check("yanlis").reason()).isEqualTo(Reason.TIMEOUT);
        assertThat(agent.questions()).isEqualTo(2); // ikincisi düz soketle yollanan soru, o da geçerli bir SNMP mesajı
    }

    @Test
    void sifresiAcilamayanCommunityIleSoruSorulmaz() throws IOException {
        assertThat(check(null).reason()).isEqualTo(Reason.COMMUNITY_UNREADABLE);
        assertThat(agent.questions()).isZero();
    }

    @Test
    void portuDinleyenYok() throws IOException {
        agent.close();
        assertThat(check("public").reason()).isEqualTo(Reason.REFUSED);
    }
}
