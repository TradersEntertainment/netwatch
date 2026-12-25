-- Son kopmanın ilk başarısız kontrolü. Cihaz düzelince silinmez, sonraki kopmada değişir.
alter table device add column first_failed_at timestamptz;
