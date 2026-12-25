package dev.netwatch;

import java.io.DataInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;

/** Gelen her bağlantıya testin söylediği gibi davranan küçük bir sunucu. */
public class FakeServer implements AutoCloseable {

    public interface Behaviour {
        void handle(Socket socket) throws Exception;
    }

    private final ServerSocket server;
    private final Thread thread;

    public FakeServer(Behaviour behaviour) throws IOException {
        server = new ServerSocket(0, 50, InetAddress.getLoopbackAddress());
        thread = new Thread(() -> {
            while (!server.isClosed()) {
                try (Socket socket = server.accept()) {
                    behaviour.handle(socket);
                } catch (Exception e) {
                    // istemci kapattı ya da sunucu durdu
                }
            }
        });
        thread.setDaemon(true);
        thread.start();
    }

    public int port() {
        return server.getLocalPort();
    }

    /** Modbus sorusunu okur, verilen cevabı aynı işlem ve birim numarasıyla yollar. */
    public static Behaviour modbus(int... pdu) {
        return socket -> {
            byte[] question = readQuestion(socket);
            socket.getOutputStream().write(frame(question[0], question[1], question[6], pdu));
        };
    }

    public static byte[] readQuestion(Socket socket) throws IOException {
        byte[] question = new byte[12];
        new DataInputStream(socket.getInputStream()).readFully(question);
        return question;
    }

    public static byte[] frame(int transactionHigh, int transactionLow, int unit, int... pdu) {
        byte[] frame = new byte[7 + pdu.length];
        frame[0] = (byte) transactionHigh;
        frame[1] = (byte) transactionLow;
        frame[5] = (byte) (1 + pdu.length);
        frame[6] = (byte) unit;
        for (int i = 0; i < pdu.length; i++) {
            frame[7 + i] = (byte) pdu[i];
        }
        return frame;
    }

    /** Bağlantı bekleyen iş parçacığı bitmeden port kapanmış sayılmaz. */
    @Override
    public void close() throws IOException {
        server.close();
        try {
            thread.join(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
