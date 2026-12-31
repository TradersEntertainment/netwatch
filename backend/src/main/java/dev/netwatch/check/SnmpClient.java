package dev.netwatch.check;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.PortUnreachableException;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import org.snmp4j.CommunityTarget;
import org.snmp4j.PDU;
import org.snmp4j.Snmp;
import org.snmp4j.asn1.BER;
import org.snmp4j.asn1.BEROutputStream;
import org.snmp4j.event.ResponseEvent;
import org.snmp4j.mp.SnmpConstants;
import org.snmp4j.smi.Integer32;
import org.snmp4j.smi.OID;
import org.snmp4j.smi.OctetString;
import org.snmp4j.smi.UdpAddress;
import org.snmp4j.smi.VariableBinding;
import org.snmp4j.transport.DefaultUdpTransportMapping;
import org.springframework.stereotype.Component;

/**
 * SNMP v1 ya da v2c cihazına tek bir OID sorar (GET). Hiçbir şey yazmaz.
 *
 * <p>SNMP, UDP kullanır. UDP'de bağlantı kurulmaz, yanlış topluluk adı kullanan soru da
 * cevapsız bırakılır. Yani "yanlış ad" ile "kapalı cihaz" dışarıdan aynı görünür.
 */
@Component
public class SnmpClient {

    /**
     * @param response cihazın cevabı, cevap yoksa null
     * @param failure  cevap neden gelmedi, geldiyse null
     */
    public record Answer(PDU response, double latencyMs, CheckOutcome failure) {

        private static Answer failed(CheckOutcome failure) {
            return new Answer(null, 0, failure);
        }
    }

    private static final int REFUSAL_WAIT_MS = 300;

    private final Snmp snmp;

    public SnmpClient() throws IOException {
        snmp = new Snmp(new DefaultUdpTransportMapping());
        snmp.listen();
    }

    @PreDestroy
    public void close() throws IOException {
        snmp.close();
    }

    public Answer ask(InetAddress host, CheckTarget target, OID oid) throws IOException {
        if (target.community() == null) {
            return Answer.failed(CheckOutcome.failure(Reason.COMMUNITY_UNREADABLE, null));
        }
        CommunityTarget<UdpAddress> agent =
                new CommunityTarget<>(new UdpAddress(host, target.port()), new OctetString(target.community()));
        agent.setVersion(target.protocol() == Protocol.SNMP_V1 ? SnmpConstants.version1 : SnmpConstants.version2c);
        agent.setTimeout(target.timeoutMs());
        agent.setRetries(0); // tek kayıp paket zaten alarm açmaz, 3 hata üst üste gelmeli

        PDU question = new PDU();
        question.setType(PDU.GET);
        question.add(new VariableBinding(oid));

        long start = System.nanoTime();
        ResponseEvent<UdpAddress> event;
        try {
            event = snmp.send(question, agent);
        } catch (IOException e) {
            return Answer.failed(TcpChecker.connectFailure(e));
        }
        if (event.getResponse() != null) {
            return new Answer(event.getResponse(), TcpChecker.millisSince(start), null);
        }
        if (event.getError() instanceof IOException e) {
            return Answer.failed(TcpChecker.connectFailure(e));
        }
        Reason reason = portClosed(agent, question) ? Reason.REFUSED : Reason.TIMEOUT;
        return Answer.failed(CheckOutcome.failure(reason, null));
    }

    /**
     * Portu dinleyen yoksa işletim sistemi "o port kapalı" diye haber yollar. SNMP4J bu haberi
     * göstermez, o yüzden aynı soru bir kez de düz bir soketle yollanır.
     */
    private static boolean portClosed(CommunityTarget<UdpAddress> agent, PDU question) throws IOException {
        byte[] message = encode(agent, question);
        try (DatagramSocket socket = new DatagramSocket()) {
            socket.connect(agent.getAddress().getInetAddress(), agent.getAddress().getPort());
            socket.setSoTimeout(REFUSAL_WAIT_MS);
            socket.send(new DatagramPacket(message, message.length));
            socket.receive(new DatagramPacket(new byte[1], 1));
            return false;
        } catch (PortUnreachableException e) {
            return true;
        } catch (SocketException | SocketTimeoutException e) {
            return false; // haber gelmedi ya da güvenlik duvarı geri çevirdi
        }
    }

    /** SNMP v1 ve v2c mesajı üç parçadır: sürüm, topluluk adı, soru. */
    private static byte[] encode(CommunityTarget<UdpAddress> agent, PDU question) throws IOException {
        Integer32 version = new Integer32(agent.getVersion());
        OctetString community = agent.getCommunity();
        int length = version.getBERLength() + community.getBERLength() + question.getBERLength();
        BEROutputStream out =
                new BEROutputStream(ByteBuffer.allocate(length + BER.getBERLengthOfLength(length) + 1));
        BER.encodeHeader(out, BER.SEQUENCE, length);
        version.encodeBER(out);
        community.encodeBER(out);
        question.encodeBER(out);
        return out.getBuffer().array();
    }
}
