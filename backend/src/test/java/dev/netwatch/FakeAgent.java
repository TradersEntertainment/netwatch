package dev.netwatch;

import java.io.IOException;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.snmp4j.CommandResponder;
import org.snmp4j.CommandResponderEvent;
import org.snmp4j.MessageException;
import org.snmp4j.PDU;
import org.snmp4j.Snmp;
import org.snmp4j.mp.StatusInformation;
import org.snmp4j.smi.Address;
import org.snmp4j.smi.OctetString;
import org.snmp4j.smi.UdpAddress;
import org.snmp4j.transport.DefaultUdpTransportMapping;

/** Yalnızca tek bir adı (community) tanıyan küçük bir SNMP cihazı. Ne cevap vereceğini test söyler. */
public class FakeAgent implements AutoCloseable, CommandResponder {

    private final Snmp snmp;
    private final int port;
    private final OctetString community;
    private final Consumer<PDU> answer;
    private final AtomicInteger questions = new AtomicInteger();
    private volatile int version = -1;

    public FakeAgent(Consumer<PDU> answer) throws IOException {
        this("public", answer);
    }

    public FakeAgent(String community, Consumer<PDU> answer) throws IOException {
        this.community = new OctetString(community);
        this.answer = answer;
        try (DatagramSocket free = new DatagramSocket()) {
            port = free.getLocalPort();
        }
        snmp = new Snmp(new DefaultUdpTransportMapping(new UdpAddress(InetAddress.getLoopbackAddress(), port)));
        snmp.addCommandResponder(this);
        snmp.listen();
    }

    public int port() {
        return port;
    }

    public int questions() {
        return questions.get();
    }

    /** Son sorunun SNMP sürümü (SnmpConstants.version1 ya da version2c) */
    public int version() {
        return version;
    }

    @Override
    public <A extends Address> void processPdu(CommandResponderEvent<A> event) {
        questions.incrementAndGet();
        version = event.getMessageProcessingModel();
        if (!new OctetString(event.getSecurityName()).equals(community)) {
            return;
        }
        PDU response = new PDU(event.getPDU());
        response.setType(PDU.RESPONSE);
        answer.accept(response);
        try {
            event.getMessageDispatcher()
                    .returnResponsePdu(
                            event.getMessageProcessingModel(),
                            event.getSecurityModel(),
                            event.getSecurityName(),
                            event.getSecurityLevel(),
                            response,
                            event.getMaxSizeResponsePDU(),
                            event.getStateReference(),
                            new StatusInformation());
        } catch (MessageException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override
    public void close() throws IOException {
        snmp.close();
    }
}
