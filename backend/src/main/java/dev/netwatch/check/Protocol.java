package dev.netwatch.check;

/** Cihazla hangi dilde konuşulacak? SNMP'nin sürümü her cihazda farklı olabilir. */
public enum Protocol {
    PING(null),
    TCP(null),
    MODBUS_TCP(502),
    SNMP_V1(161),
    SNMP_V2C(161);

    private final Integer defaultPort;

    Protocol(Integer defaultPort) {
        this.defaultPort = defaultPort;
    }

    /** Protokolün bilinen portu. Yoksa null. */
    public Integer defaultPort() {
        return defaultPort;
    }

    public boolean isSnmp() {
        return this == SNMP_V1 || this == SNMP_V2C;
    }
}
