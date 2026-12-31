package dev.netwatch.device;

import java.util.List;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.stereotype.Component;

/**
 * Önceki sürümlerin açık yazdığı community'leri şifreler. SQL şifreleyemediği için Java'dadır,
 * Flyway onu db/migration klasöründekilerle birlikte sırası gelince çalıştırır.
 */
@Component
class V6__community_sifreli extends BaseJavaMigration {

    private record Row(long id, String community) {}

    private final SecretBox box;

    V6__community_sifreli(SecretBox box) {
        this.box = box;
    }

    @Override
    public void migrate(Context context) {
        JdbcTemplate database = new JdbcTemplate(new SingleConnectionDataSource(context.getConnection(), true));
        database.execute("alter table device alter column community type text"); // şifreli hâli daha uzun
        List<Row> rows = database.query(
                "select id, community from device where community is not null",
                (row, i) -> new Row(row.getLong("id"), row.getString("community")));
        for (Row row : rows) {
            database.update(
                    "update device set community = ? where id = ?", box.seal(row.community()).sealed(), row.id());
        }
        // PostgreSQL değişen satırın eskisini dosyada bir süre tutar. Tablo baştan yazılınca o da gider.
        database.execute("alter table device alter column community type text using community || ''");
    }
}
