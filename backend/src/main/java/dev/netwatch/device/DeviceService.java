package dev.netwatch.device;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Lines;
import dev.netwatch.check.Reachability;
import dev.netwatch.check.Reason;
import dev.netwatch.read.ReadFailure;
import dev.netwatch.read.ReadOutcome;
import dev.netwatch.read.ReadingService;
import dev.netwatch.read.ReadingService.Reading;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.stream.IntStream;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class DeviceService {

    /** Kontrolde sorulanlar. Kontrol sürerken bunlardan biri değiştiyse sonuç başka bir soruya aittir. */
    private record Asked(CheckTarget target, List<ModelPoint> points) {

        static Asked of(Device device) {
            return new Asked(device.target(), device.points());
        }
    }

    /** @param healthy son kontrolde sorun yoktu */
    private record Before(Asked asked, boolean healthy) {}

    /** @param values son okunan değerlerin yerine geçecekler, onlara dokunulmayacaksa null */
    private record Answers(CheckOutcome outcome, List<PointValue> values) {

        /** Okuma başladıktan sonra kopan bağlantıyı hattın meşgul olması koparmaz, ilk değere bakmak yeter. */
        boolean turnedAway() {
            return outcome.turnedAway()
                    || values != null && values.get(0).failure() == ReadFailure.CONNECTION_LOST;
        }
    }

    private final DeviceRepository devices;
    private final DeviceModelRepository models;
    private final CheckResultRepository results;
    private final Reachability reachability;
    private final ReadingService reading;
    private final Lines lines;
    private final TransactionTemplate transaction;

    DeviceService(
            DeviceRepository devices,
            DeviceModelRepository models,
            CheckResultRepository results,
            Reachability reachability,
            ReadingService reading,
            Lines lines,
            TransactionTemplate transaction) {
        this.devices = devices;
        this.models = models;
        this.results = results;
        this.reachability = reachability;
        this.reading = reading;
        this.lines = lines;
        this.transaction = transaction;
    }

    public List<DeviceView> list() {
        return devices.findAll(Sort.by("id")).stream().map(DeviceView::of).toList();
    }

    public boolean isEmpty() {
        return devices.count() == 0;
    }

    @Transactional
    public DeviceView create(DeviceRequest request) {
        requireFreeName(request, -1L);
        return DeviceView.of(devices.saveAndFlush(new Device(request, model(request), now())));
    }

    @Transactional
    public DeviceView update(Long id, DeviceRequest request) {
        Device device = devices.findForUpdate(id).orElseThrow(NotFoundException::device);
        requireFreeName(request, id);
        device.apply(request, model(request), now());
        return DeviceView.of(device);
    }

    @Transactional
    public void delete(Long id) {
        devices.delete(devices.findForUpdate(id).orElseThrow(NotFoundException::device));
    }

    public List<ResultView> lastResults(Long id, int count) {
        return results.findByDeviceIdOrderByCheckedAtDescIdDesc(id, Limit.of(count)).stream()
                .map(ResultView::of)
                .toList();
    }

    /** Kaydetmeden dener. Sıra bekleyen sorunun cevapsızlığı yanlış ayar sanılmasın diye hatta tek başınadır. */
    public ResultView tryOut(TargetRequest request) {
        CheckTarget target = request.toTarget();
        return ResultView.of(lines.alone(target, () -> reachability.check(target)), now());
    }

    /** Kaydetmeden tek bir değer okur. */
    public ReadView read(ReadRequest request) {
        CheckTarget target = request.target().toTarget();
        Reading read = lines.talk(target, () -> reading.read(target, request.toPoint()), Reading::turnedAway);
        return ReadView.of(read, request.conversion(), now());
    }

    public List<Long> findDue() {
        return devices.findDue(now());
    }

    /** Cihazı kontrol eder, erişim tamamsa modelinin değerlerini de okur, sonucu yazar. */
    public DeviceView check(Long id) {
        Before before = transaction.execute(status -> {
            Device device = devices.findById(id).orElseThrow(NotFoundException::device);
            return new Before(Asked.of(device), device.getConsecutiveFailures() == 0);
        });
        Asked asked = before.asked();
        // Çalışan cihaz susarsa sırada bekletilmiş olabilir. Zaten susan yeniden sorulmaz, hattı boşuna tutar.
        Answers answers = lines.talk(
                asked.target(),
                () -> ask(asked),
                answer -> answer.turnedAway()
                        || before.healthy() && answer.outcome().reason() == Reason.NO_RESPONSE);
        return save(id, asked, answers);
    }

    /** Cihaz cevap vermezse saniyeler sürer, o sırada veritabanı bağlantısı tutulmaz. */
    private Answers ask(Asked asked) {
        CheckOutcome outcome = reachability.check(asked.target());
        if (!outcome.readable() || asked.points().isEmpty()) {
            return new Answers(outcome, null);
        }
        List<ReadOutcome> reads = reading.readAll(
                asked.target(), asked.points().stream().map(ModelPoint::toReadPoint).toList());
        if (reads.stream().allMatch(ReadOutcome::unanswered)) {
            // Değerler mi okunamıyor, yoksa cihaz bu arada sustu mu? Sustuysa eski değerler kalsın.
            CheckOutcome again = reachability.check(asked.target());
            if (!again.readable()) {
                return new Answers(again, null);
            }
        }
        if (!outcome.reachable()) {
            // Yoklanan register'da hata var. Modelin değerlerinden biri okunduysa cihaz çalışıyordur.
            ReadOutcome read = reads.stream()
                    .filter(one -> one.failure() == null)
                    .findFirst()
                    .orElse(null);
            if (read == null) {
                return new Answers(outcome, null);
            }
            outcome = CheckOutcome.success(read.latencyMs());
        }
        return new Answers(
                outcome,
                IntStream.range(0, reads.size())
                        .mapToObj(i -> PointValue.of(asked.points().get(i), reads.get(i)))
                        .toList());
    }

    private DeviceView save(Long id, Asked asked, Answers answers) {
        return transaction.execute(status -> {
            Device device = devices.findForUpdate(id).orElseThrow(NotFoundException::device);
            if (device.isEnabled() && Asked.of(device).equals(asked)) {
                Instant now = now();
                device.record(answers.outcome(), now);
                if (answers.values() != null) {
                    device.recordValues(answers.values(), now);
                }
                results.save(new CheckResult(id, answers.outcome(), now));
            }
            return DeviceView.of(device);
        });
    }

    @Transactional
    public int deleteResultsOlderThan(int days) {
        return results.deleteOlderThan(now().minus(days, ChronoUnit.DAYS));
    }

    private void requireFreeName(DeviceRequest request, Long id) {
        if (devices.existsByNameAndIdNot(request.name().strip(), id)) {
            throw new NameTakenException("Bu adda bir cihaz var");
        }
    }

    private DeviceModel model(DeviceRequest request) {
        if (request.modelId() == null) {
            return null;
        }
        DeviceModel model = models.findById(request.modelId())
                .orElseThrow(() -> new InvalidFieldException("modelId", "Bu model artık yok, başkasını seç"));
        if (model.getKind() != ModelKind.of(request.target().protocol())) {
            throw new InvalidFieldException("modelId", "Bu model başka bir protokol için");
        }
        return model;
    }

    /** PostgreSQL mikrosaniye tutar. Fazlası atılmazsa kaydedilen ile dönen değer farklı olur. */
    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
