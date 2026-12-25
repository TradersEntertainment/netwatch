package dev.netwatch.check;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.function.Predicate;
import java.util.function.Supplier;
import org.springframework.stereotype.Component;

/**
 * Aynı hattaki (adres ve port) konuşmalar. Bazı cihazlar ve ağ geçitleri tek bağlantıyla ilgilenir,
 * ikincisini kapatır ya da bekletir. O zaman sağlam cihaz arızalı görünmesin diye hat boşalınca yeniden sorulur.
 */
@Component
public class Lines {

    private static class Line {
        /** Konuşmalar okuma kilidiyle yan yana yürür, yazma kilidini alan hatta tek başınadır. */
        final ReentrantReadWriteLock lock = new ReentrantReadWriteLock(true);
        /** Başlayan konuşmalar. Araya girip hemen biten de böyle fark edilir. */
        final AtomicInteger started = new AtomicInteger();
    }

    private final Map<String, Line> lines = new ConcurrentHashMap<>();

    private Line line(CheckTarget device) {
        return lines.computeIfAbsent(device.line(), key -> new Line());
    }

    /**
     * @param askAgain sonucun sebebi meşgul hat olabilir mi? Hat meşgulse konuşma bir kez daha, bu sefer
     *                 tek başına yapılır
     */
    public <T> T talk(CheckTarget device, Supplier<T> conversation, Predicate<T> askAgain) {
        if (device.line() == null) {
            return conversation.get();
        }
        Line line = line(device);
        line.lock.readLock().lock();
        try {
            int mine = line.started.incrementAndGet();
            boolean busy = line.lock.getReadLockCount() > 1;
            T answer = conversation.get();
            busy |= line.started.get() != mine;
            if (!busy || !askAgain.test(answer)) {
                return answer;
            }
        } finally {
            line.lock.readLock().unlock();
        }
        return alone(device, conversation);
    }

    /** Konuşma hatta tek başınadır. Cihaz susarsa ya da geri çevirirse sebebi meşgul hat değildir. */
    public <T> T alone(CheckTarget device, Supplier<T> conversation) {
        if (device.line() == null) {
            return conversation.get();
        }
        Line line = line(device);
        line.lock.writeLock().lock();
        try {
            return conversation.get();
        } finally {
            line.lock.writeLock().unlock();
        }
    }
}
