package dev.netwatch;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.testcontainers.containers.PostgreSQLContainer;

/** Uygulamanın tamamını gerçek bir PostgreSQL ile açar. Docker'ın çalışıyor olması gerekir. */
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(properties = {"netwatch.monitor-enabled=false", "netwatch.key-file=target/test.key"})
@AutoConfigureMockMvc
@Import(DatabaseTest.Postgres.class)
public @interface DatabaseTest {

    @TestConfiguration(proxyBeanMethods = false)
    class Postgres {
        @Bean
        @ServiceConnection
        PostgreSQLContainer<?> postgres() {
            return new PostgreSQLContainer<>("postgres:16-alpine");
        }
    }
}
