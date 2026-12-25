package dev.netwatch.monitor;

import dev.netwatch.device.NotFoundException;
import dev.netwatch.device.DeviceService;
import jakarta.annotation.PreDestroy;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Zamanı gelen cihazları kontrol eder. Cevap vermeyen bir cihaz diğerlerini bekletmez. */
@Component
@ConditionalOnProperty("netwatch.monitor-enabled")
class Monitor {

    private static final Logger log = LoggerFactory.getLogger(Monitor.class);
    private static final int PARALLEL_CHECKS = 64; // çoğu yalnızca bekler
    private static final int KEEP_RESULTS_DAYS = 30;

    private final DeviceService devices;
    private final ExecutorService workers = Executors.newFixedThreadPool(PARALLEL_CHECKS);
    private final Set<Long> running = ConcurrentHashMap.newKeySet();

    Monitor(DeviceService devices) {
        this.devices = devices;
    }

    @Scheduled(fixedDelay = 1000)
    void startDueChecks() {
        for (Long id : devices.findDue()) {
            if (running.add(id)) {
                workers.execute(() -> check(id));
            }
        }
    }

    private void check(Long id) {
        try {
            devices.check(id);
        } catch (NotFoundException e) {
            log.debug("Cihaz kontrol sürerken silindi: {}", id);
        } catch (RuntimeException e) {
            log.error("Cihaz {} kontrol edilemedi", id, e);
        } finally {
            running.remove(id);
        }
    }

    @Scheduled(initialDelay = 60_000, fixedDelay = 6 * 3_600_000)
    void deleteOldResults() {
        int deleted = devices.deleteResultsOlderThan(KEEP_RESULTS_DAYS);
        log.info("{} eski sonuç silindi", deleted);
    }

    @PreDestroy
    void stop() {
        workers.shutdownNow();
    }
}
