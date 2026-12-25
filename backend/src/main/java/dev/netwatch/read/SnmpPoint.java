package dev.netwatch.read;

/** SNMP'de okunacak yer, örneğin sysDescr için 1.3.6.1.2.1.1.1.0. */
public record SnmpPoint(String oid) implements ReadPoint {}
