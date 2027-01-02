package dev.netwatch.account;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Set;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Başka bir site, panele girmiş birinin tarayıcısına gizlice istek yaptıramasın (CSRF). Tarayıcı
 * isteğin hangi sayfadan geldiğini kendisi yazar, sayfa bunu değiştiremez.
 */
class SameOriginFilter extends OncePerRequestFilter {

    private static final Set<String> READ_ONLY = Set.of("GET", "HEAD", "OPTIONS");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain next)
            throws ServletException, IOException {
        if (READ_ONLY.contains(request.getMethod()) || fromOurPage(request)) {
            next.doFilter(request, response);
        } else {
            response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        }
    }

    private static boolean fromOurPage(HttpServletRequest request) {
        String site = request.getHeader("Sec-Fetch-Site");
        if (site != null) {
            return site.equals("same-origin") || site.equals("none");
        }
        // Eski tarayıcı ya da localhost olmayan HTTP adresi: yalnızca Origin gelir
        String origin = request.getHeader("Origin");
        return origin == null || origin.endsWith("://" + request.getHeader("Host")); // curl ikisini de yollamaz
    }
}
