-- Panele girebilen tek kullanıcı. id hep 1'dir, ikinci satır eklenemez.
create table account (
    id            integer      primary key check (id = 1),
    name          varchar(50)  not null,
    password_hash varchar(100) not null, -- bcrypt, şifrenin kendisi hiçbir yerde durmaz
    created_at    timestamptz  not null default now()
);
