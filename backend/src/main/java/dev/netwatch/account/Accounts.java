package dev.netwatch.account;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

/** Panelin tek kullanıcısı. Hazır bir şifre yoktur, paneli ilk açan kendi kullanıcısını oluşturur. */
@Service
class Accounts {

    private record Account(String name, String passwordHash) {}

    private final JdbcClient database;
    private final LoginGuard guard;
    private final PasswordEncoder encoder = new BCryptPasswordEncoder();

    Accounts(JdbcClient database, LoginGuard guard) {
        this.database = database;
        this.guard = guard;
    }

    boolean exists() {
        return database.sql("select count(*) from account").query(Integer.class).single() > 0;
    }

    /** Aynı anda iki kişi denerse yalnızca biri oluşturur, veritabanı ikincisini almaz. */
    void create(NewAccount input) {
        if (exists()) {
            throw alreadyThere();
        }
        int added = database.sql(
                        "insert into account (id, name, password_hash) values (1, ?, ?) on conflict do nothing")
                .param(input.name().strip())
                .param(encoder.encode(input.password()))
                .update();
        if (added == 0) {
            throw alreadyThere();
        }
    }

    private static RefusedException alreadyThere() {
        return new RefusedException(HttpStatus.CONFLICT, null, "Kullanıcı daha önce oluşturulmuş, onunla giriş yap");
    }

    /** Denemeler sırayla bakılır: aynı anda yüzlercesi gönderilse de sınır aşılmaz. */
    synchronized void check(Credentials input) {
        if (guard.closed()) {
            throw new RefusedException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    null,
                    "Çok fazla yanlış deneme oldu, " + LoginGuard.WAIT.toSeconds() + " saniye sonra yeniden dene");
        }
        boolean right = database.sql("select name, password_hash from account")
                .query((row, i) -> new Account(row.getString("name"), row.getString("password_hash")))
                .optional()
                .filter(account -> encoder.matches(input.password(), account.passwordHash()))
                .filter(account -> account.name().equalsIgnoreCase(input.name().strip()))
                .isPresent();
        if (!right) {
            guard.failed();
            // Hangisinin yanlış olduğu söylenmez, adı deneyerek bulmak kolaylaşırdı
            throw new RefusedException(HttpStatus.UNAUTHORIZED, "password", "Kullanıcı adı ya da şifre yanlış");
        }
        guard.reset();
    }
}
