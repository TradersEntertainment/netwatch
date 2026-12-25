package dev.netwatch.check;

import java.net.InetAddress;
import java.util.Set;

/** Yeni bir protokol eklemek için bu arayüzü yazmak yeter. */
interface Checker {

    Set<Protocol> protocols();

    /**
     * @param host target.address() değerinin çözülmüş hâli
     */
    CheckOutcome check(InetAddress host, CheckTarget target) throws Exception;
}
