package dev.netwatch.monitor;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.DatabaseTest;
import dev.netwatch.check.Protocol;
import dev.netwatch.device.DeviceRequest;
import dev.netwatch.device.DeviceService;
import dev.netwatch.device.DeviceView;
import dev.netwatch.device.TargetRequest;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.time.Duration;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@DatabaseTest
class MonitorTest {

    @Autowired
    DeviceService devices;

    private Long add(String name, int port, boolean enabled) {
        TargetRequest target = new TargetRequest("127.0.0.1", Protocol.TCP, port, null, null, 500);
        return devices.create(new DeviceRequest(name, target, null, 60, null, enabled)).id();
    }

    private DeviceView get(Long id) {
        return devices.list().stream().filter(d -> d.id().equals(id)).findFirst().orElseThrow();
    }

    @Test
    void zamaniGelenleriKontrolEderKapaliOlaniAtlar() throws Exception {
        Monitor monitor = new Monitor(devices);
        try (ServerSocket server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress())) {
            Long watched = add("İzlenen", server.getLocalPort(), true);
            Long paused = add("İzlenmeyen", server.getLocalPort(), false);

            monitor.startDueChecks();

            Awaitility.await().atMost(Duration.ofSeconds(5)).until(() -> get(watched).last() != null);
            assertThat(get(watched).last().reason()).isNull();
            assertThat(get(paused).last()).isNull();
            assertThat(devices.findDue()).doesNotContain(watched, paused); // sıradaki 60 saniye sonra
        } finally {
            monitor.stop();
        }
    }
}
