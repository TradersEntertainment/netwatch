package dev.netwatch;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** Spring'in hazır kullanıcısı kapalıdır, kullanıcıyı account paketi bilir. */
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
@EnableScheduling
public class NetwatchApplication {

    public static void main(String[] args) {
        SpringApplication.run(NetwatchApplication.class, args);
    }
}
