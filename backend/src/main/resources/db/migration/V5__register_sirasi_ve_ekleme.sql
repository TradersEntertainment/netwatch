alter table model_point
    add column value_offset   numeric not null default 0, -- sayı çarpıldıktan sonra eklenir
    add column register_order varchar(4);                 -- yalnızca 32 bitlik Modbus değerlerinde

-- Bugüne kadar hepsi ABCD okunuyordu, öyle kalır
update model_point
set register_order = 'ABCD'
where value_format in ('UINT32', 'INT32', 'FLOAT32')
  and register_type in ('HOLDING_REGISTER', 'INPUT_REGISTER');
