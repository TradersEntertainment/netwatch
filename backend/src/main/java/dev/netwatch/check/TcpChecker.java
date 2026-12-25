package dev.netwatch.check;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NoRouteToHostException;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.util.Locale;
import java.util.Set;
import org.springframework.stereotype.Component;

/** Port açık mı? Bağlanır ve hemen kapatır. Süre, bağlantının kurulma süresidir. */
@Component
class TcpChecker implements Checker {

    @Override
    public Set<Protocol> protocols() {
        return Set.of(Protocol.TCP);
    }

    @Override
    public CheckOutcome check(InetAddress host, CheckTarget target) throws IOException {
        long start = System.nanoTime();
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, target.port()), target.timeoutMs());
            return CheckOutcome.success(millisSince(start));
        } catch (IOException e) {
            return connectFailure(e);
        }
    }

    static double millisSince(long startNanos) {
        return (System.nanoTime() - startNanos) / 1_000_000.0;
    }

    /** Bağlantı kurulamadı. Java'nın hatasını sebebe çevirir, tanımadığını yukarı fırlatır. */
    static CheckOutcome connectFailure(IOException error) throws IOException {
        String message = String.valueOf(error.getMessage()).toLowerCase(Locale.ROOT);
        Reason reason;
        if (error instanceof SocketTimeoutException || message.contains("timed out")) {
            reason = Reason.TIMEOUT;
        } else if (error instanceof NoRouteToHostException || message.contains("unreachable")) {
            reason = Reason.NO_ROUTE;
        } else if (error instanceof SocketException && message.contains("refused")) {
            reason = Reason.REFUSED;
        } else {
            throw error;
        }
        return CheckOutcome.failure(reason, null);
    }
}
