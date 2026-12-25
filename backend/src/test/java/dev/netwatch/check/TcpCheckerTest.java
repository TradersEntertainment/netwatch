package dev.netwatch.check;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import dev.netwatch.FakeServer;
import java.io.IOException;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.NoRouteToHostException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

class TcpCheckerTest {

    private static CheckOutcome check(int port) throws IOException {
        CheckTarget target = new CheckTarget("127.0.0.1", Protocol.TCP, port, null, null, Duration.ofMillis(500));
        return new TcpChecker().check(InetAddress.getLoopbackAddress(), target);
    }

    @Test
    void acikVeKapaliPort() throws IOException {
        FakeServer server = new FakeServer(socket -> {});
        assertThat(check(server.port()).reachable()).isTrue();
        server.close();
        assertThat(check(server.port()).reason()).isEqualTo(Reason.REFUSED);
    }

    static Stream<Arguments> errors() {
        return Stream.of(
                Arguments.of(new SocketTimeoutException("Connect timed out"), Reason.TIMEOUT),
                Arguments.of(new ConnectException("Connection timed out: no further information"), Reason.TIMEOUT),
                Arguments.of(new ConnectException("Connection refused: no further information"), Reason.REFUSED),
                Arguments.of(new NoRouteToHostException("No route to host"), Reason.NO_ROUTE),
                Arguments.of(new SocketException("Network is unreachable"), Reason.NO_ROUTE));
    }

    @ParameterizedTest
    @MethodSource("errors")
    void hataSebebeCevrilir(IOException error, Reason reason) throws IOException {
        assertThat(TcpChecker.connectFailure(error).reason()).isEqualTo(reason);
    }

    @Test
    void taninmayanHataSaklanmaz() {
        IOException error = new SocketException("Permission denied");
        assertThatThrownBy(() -> TcpChecker.connectFailure(error)).isSameAs(error);
    }
}
