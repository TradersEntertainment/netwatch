-- Cihaz şimdiki ayarıyla en son ne zaman cevap verdi?
alter table device add column last_answered_at timestamptz;

update device
set last_answered_at = case when state <> 'ERISILEMEZ' then last_checked_at else last_read_at end;
