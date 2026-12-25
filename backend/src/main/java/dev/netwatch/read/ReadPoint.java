package dev.netwatch.read;

/** Cihazın içinde okunacak yer. */
public sealed interface ReadPoint permits ModbusPoint, SnmpPoint {}
