package dev.netwatch.account;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.savedrequest.NullRequestCache;

/** Burada adı geçmeyen her adres giriş ister. Yeni eklenen bir istek de kendiliğinden kapalıdır. */
@Configuration(proxyBeanMethods = false)
class SecurityConfig {

    @Bean
    SecurityFilterChain security(HttpSecurity http, AuthenticationEntryPoint askToSignIn) throws Exception {
        http.authorizeHttpRequests(rules -> rules.dispatcherTypeMatchers(DispatcherType.ERROR)
                        .permitAll()
                        // Giriş ekranı da bu sayfadadır. İçinde cihaz bilgisi yoktur, onlar API'den gelir.
                        .requestMatchers(HttpMethod.GET, "/", "/index.html", "/favicon.svg", "/assets/**")
                        .permitAll()
                        .requestMatchers(HttpMethod.GET, "/actuator/health")
                        .permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/setup", "/api/login", "/api/logout")
                        .permitAll()
                        .anyRequest()
                        .authenticated())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(askToSignIn))
                .addFilterBefore(new SameOriginFilter(), AuthorizationFilter.class)
                .csrf(AbstractHttpConfigurer::disable) // bu işi SameOriginFilter yapar
                .logout(AbstractHttpConfigurer::disable) // AccountController yapar
                .requestCache(cache -> cache.requestCache(new NullRequestCache())); // girmeyene oturum açılmasın
        return http.build();
    }

    /** Panel bu cevabı görünce giriş ekranını, kullanıcı hiç yoksa oluşturma ekranını açar. */
    @Bean
    AuthenticationEntryPoint askToSignIn(Accounts accounts, ObjectMapper json) {
        return (request, response, error) -> {
            response.setStatus(HttpStatus.UNAUTHORIZED.value());
            response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
            json.writeValue(
                    response.getOutputStream(),
                    Map.of("status", 401, "detail", "Önce giriş yap", "setup", !accounts.exists()));
        };
    }
}
