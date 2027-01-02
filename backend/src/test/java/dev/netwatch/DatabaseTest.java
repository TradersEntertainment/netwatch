package dev.netwatch;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.autoconfigure.web.servlet.MockMvcBuilderCustomizer;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.testcontainers.containers.PostgreSQLContainer;

/**
 * Uygulamanın tamamını gerçek bir PostgreSQL ile açar. Docker'ın çalışıyor olması gerekir.
 * MockMvc istekleri giriş yapmış sayılır, girişin kendisini AccountApiTest gerçek HTTP ile dener.
 */
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(
        webEnvironment = WebEnvironment.RANDOM_PORT,
        properties = {"netwatch.monitor-enabled=false", "netwatch.key-file=target/test.key"})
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

        @Bean
        MockMvcBuilderCustomizer signedIn() {
            return builder -> builder.defaultRequest(get("/").with(user("deneme")));
        }
    }
}
