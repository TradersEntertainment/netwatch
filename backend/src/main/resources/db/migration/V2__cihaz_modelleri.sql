create table device_model (
    id   bigint generated always as identity primary key,
    name varchar(100) not null constraint uq_device_model_name unique,
    kind varchar(10)  not null -- MODBUS ya da SNMP
);

-- O modelden okunacak değerler
create table model_point (
    model_id         bigint      not null references device_model (id) on delete cascade,
    position         integer     not null,
    name             varchar(60) not null,
    unit             varchar(20),
    scale            numeric     not null, -- cihazdan gelen sayı bununla çarpılır
    register_type    varchar(20),          -- yalnızca Modbus
    register_address integer,              -- yalnızca Modbus
    value_format     varchar(10),          -- yalnızca Modbus
    oid              varchar(500),         -- yalnızca SNMP
    primary key (model_id, position)
);

alter table device
    add column model_id     bigint references device_model (id),
    add column last_values  jsonb, -- modelin değerleri en son ne okundu
    add column last_read_at timestamptz;

create index ix_device_model on device (model_id);
