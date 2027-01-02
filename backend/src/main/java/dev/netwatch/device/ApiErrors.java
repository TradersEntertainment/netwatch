package dev.netwatch.device;

import com.fasterxml.jackson.databind.JsonMappingException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** Hataları formun anlayacağı biçime çevirir: hangi alan, ne yanlış? */
@RestControllerAdvice
class ApiErrors {

    private static final Logger log = LoggerFactory.getLogger(ApiErrors.class);

    /** Birden çok değere bakan kurallar bir yöntemdir. Hatası formda bu alanın altında görünür. */
    private static final Map<String, String> RULE_FIELD =
            Map.of(
                    "portPresent", "port",
                    "oidValid", "oid",
                    "pointPresent", "protocol",
                    "scaleUsable", "scale",
                    "pointsMatchKind", "points",
                    "passwordFits", "password");

    @ExceptionHandler
    ProblemDetail invalid(MethodArgumentNotValidException error) {
        Map<String, String> fields = new LinkedHashMap<>();
        error.getFieldErrors().forEach(field -> {
            String path = field.getField();
            String name = path.substring(path.lastIndexOf('.') + 1);
            // Listedeki hatanın sırası da söylenir: points[2].modbus.registerAddress → points[2].registerAddress
            String row = path.contains("].") ? path.substring(0, path.indexOf("].") + 2) : "";
            fields.putIfAbsent(row + RULE_FIELD.getOrDefault(name, name), field.getDefaultMessage());
        });
        return problem(HttpStatus.BAD_REQUEST, "Bazı alanlar eksik ya da yanlış", fields);
    }

    /** Değer daha kurallara bakılmadan okunamadı, örneğin sayı int'e sığmayacak kadar büyük. */
    @ExceptionHandler
    ProblemDetail unreadable(HttpMessageNotReadableException error) {
        if (error.getCause() instanceof JsonMappingException json && !json.getPath().isEmpty()) {
            String name = json.getPath().get(json.getPath().size() - 1).getFieldName();
            if (name != null) {
                return problem(
                        HttpStatus.BAD_REQUEST,
                        "Bazı alanlar eksik ya da yanlış",
                        Map.of(name, "Bu değer geçersiz ya da çok büyük"));
            }
        }
        return problem(HttpStatus.BAD_REQUEST, "İstek okunamadı", Map.of());
    }

    @ExceptionHandler
    ProblemDetail nameTaken(NameTakenException error) {
        return problem(HttpStatus.CONFLICT, error.getMessage(), Map.of("name", error.getMessage()));
    }

    @ExceptionHandler
    ProblemDetail invalidField(InvalidFieldException error) {
        return problem(HttpStatus.BAD_REQUEST, error.getMessage(), Map.of(error.field(), error.getMessage()));
    }

    @ExceptionHandler
    ProblemDetail modelInUse(ModelInUseException error) {
        return problem(HttpStatus.CONFLICT, error.getMessage(), Map.of());
    }

    /** Örneğin model silinirken aynı anda o modelle cihaz eklendi. Yeniden deneyen gerçek sebebi görür. */
    @ExceptionHandler({DataIntegrityViolationException.class, ConcurrencyFailureException.class})
    ProblemDetail collided(DataAccessException error) {
        log.warn("Kayıt başka bir değişiklikle çakıştı", error);
        return problem(HttpStatus.CONFLICT, "Aynı anda başka bir değişiklik yapıldı, yeniden dene", Map.of());
    }

    @ExceptionHandler
    ProblemDetail notFound(NotFoundException error) {
        return problem(HttpStatus.NOT_FOUND, error.getMessage(), Map.of());
    }

    private static ProblemDetail problem(HttpStatus status, String message, Map<String, String> fields) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, message);
        problem.setProperty("fields", fields);
        return problem;
    }
}
