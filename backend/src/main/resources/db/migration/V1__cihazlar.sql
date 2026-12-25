create table device (
    id                   bigint generated always as identity primary key,
    name                 varchar(100) not null constraint uq_device_name unique,
    address              varchar(253) not null,
    protocol             varchar(20)  not null,
    port                 integer,
    unit_id              integer,       -- yalnızca Modbus
    community            varchar(100),  -- yalnızca SNMP
    timeout_ms           integer      not null,
    interval_seconds     integer      not null,
    latency_warn_ms      integer,
    enabled              boolean      not null,

    -- Son durum. Her kontrolden sonra güncellenir.
    state                varchar(20),
    consecutive_failures integer      not null,
    next_check_at        timestamptz  not null,
    last_checked_at      timestamptz,
    last_latency_ms      double precision,
    last_reason          varchar(30),
    last_ping_replied    boolean,
    last_detail          varchar(200)
);

create table check_result (
    id           bigint generated always as identity primary key,
    device_id    bigint      not null references device (id) on delete cascade,
    checked_at   timestamptz not null,
    latency_ms   double precision,
    reason       varchar(30), -- boşsa cihaz cevap verdi
    ping_replied boolean,
    detail       varchar(200)
);

create index ix_check_result_device on check_result (device_id, checked_at desc);
create index ix_check_result_checked_at on check_result (checked_at);
