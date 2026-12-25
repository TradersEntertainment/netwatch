package dev.netwatch;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class NetwatchApplication {

    public static void main(String[] args) {
        SpringApplication.run(NetwatchApplication.class, args);
    }
}
