package dev.netwatch.account;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Giriş yapmadan kullanılabilen üç istek. Öbürlerinin hepsini SecurityConfig kapatır. */
@RestController
@RequestMapping("/api")
class AccountController {

    private final Accounts accounts;
    private final SecurityContextRepository sessions = new HttpSessionSecurityContextRepository();

    AccountController(Accounts accounts) {
        this.accounts = accounts;
    }

    /** İlk kullanıcıyı oluşturur ve içeri alır. Kullanıcı varsa kabul edilmez. */
    @PostMapping("/setup")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void setup(@Valid @RequestBody NewAccount input, HttpServletRequest request, HttpServletResponse response) {
        accounts.create(input);
        letIn(input.name().strip(), request, response);
    }

    @PostMapping("/login")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void login(@Valid @RequestBody Credentials input, HttpServletRequest request, HttpServletResponse response) {
        accounts.check(input);
        letIn(input.name().strip(), request, response);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest request) {
        endSession(request);
        SecurityContextHolder.clearContext();
    }

    /** Her girişte oturumun numarası yenidir: önceden bilinen bir numarayla içeri girilemez. */
    private void letIn(String name, HttpServletRequest request, HttpServletResponse response) {
        endSession(request);
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(name, null, AuthorityUtils.NO_AUTHORITIES));
        SecurityContextHolder.setContext(context);
        sessions.saveContext(context, request, response);
    }

    private static void endSession(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
    }

    @ExceptionHandler
    ResponseEntity<ProblemDetail> refused(RefusedException error) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(error.status(), error.getMessage());
        problem.setProperty("fields", error.field() == null ? Map.of() : Map.of(error.field(), error.getMessage()));
        return ResponseEntity.of(problem).build();
    }
}
