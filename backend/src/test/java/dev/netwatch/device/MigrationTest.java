package dev.netwatch.device;

import static org.assertj.core.api.Assertions.assertThat;

import dev.netwatch.DatabaseTest;
import java.util.List;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Dolu bir veritabanı yeni sürüme geçince eski modeller aynı çalışmalıdır. */
@DatabaseTest
class MigrationTest {

    @Autowired
    DataSource source;

    @Autowired
    JdbcClient database;

    private void migrate(String version) {
        Flyway.configure()
                .dataSource(source)
                .schemas("eski")
                .target(version)
                .load()
                .migrate();
    }

    @Test
    void eskiModellerAbcdVeSifirEklemeyleKalir() {
        migrate("4");
        database.sql("insert into eski.device_model (name, kind) values ('Eski', 'MODBUS')").update();
        database.sql("""
                insert into eski.model_point
                    (model_id, position, name, scale, register_type, register_address, value_format, oid)
                values (1, 0, 'Güç', 0.1, 'INPUT_REGISTER', 12, 'FLOAT32', null),
                       (1, 1, 'Sıcaklık', 1, 'HOLDING_REGISTER', 0, 'INT16', null),
                       (1, 2, 'Kapı', 1, 'COIL', 0, 'FLOAT32', null),
                       (1, 3, 'Port', 1, null, null, null, '1.3.6.1')""").update();
        migrate("5");
        List<String> rows = database.sql("""
                        select concat_ws(' ', name, scale, value_offset, coalesce(register_order, '-'))
                        from eski.model_point order by position""")
                .query(String.class)
                .list();
        assertThat(rows).containsExactly("Güç 0.1 0 ABCD", "Sıcaklık 1 0 -", "Kapı 1 0 -", "Port 1 0 -");
    }
}
