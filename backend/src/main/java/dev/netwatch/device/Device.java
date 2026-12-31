package dev.netwatch.device;

import dev.netwatch.check.CheckOutcome;
import dev.netwatch.check.CheckTarget;
import dev.netwatch.check.Protocol;
import dev.netwatch.check.Reason;
import jakarta.persistence.Convert;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.ManyToOne;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.stream.IntStream;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** İzlenen cihaz: adresi, protokolü, modeli ve son durumu. */
@Entity
public class Device {

    /** Bu hatalarda cihaza soru sorulamamıştır, kopma sayılmazlar. */
    private static final Set<Reason> OURS = Set.of(Reason.CHECK_FAILED, Reason.COMMUNITY_UNREADABLE);

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;
    private String address;

    @Enumerated(EnumType.STRING)
    private Protocol protocol;

    private Integer port;
    private Integer unitId;

    @Convert(converter = SecretConverter.class)
    private Secret community;

    private int timeoutMs;
    private int intervalSeconds;
    private Integer latencyWarnMs;
    private boolean enabled;

    @ManyToOne(fetch = FetchType.LAZY)
    private DeviceModel model;

    @Enumerated(EnumType.STRING)
    private DeviceState state;

    private int consecutiveFailures;
    private Instant nextCheckAt;
    private Instant lastCheckedAt;
    private Double lastLatencyMs;

    @Enumerated(EnumType.STRING)
    private Reason lastReason;

    private Boolean lastPingReplied;
    private String lastDetail;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<PointValue> lastValues;

    private Instant lastReadAt;
    private Instant lastAnsweredAt;
    private Instant firstFailedAt;

    protected Device() {}

    Device(DeviceRequest request, Secret community, DeviceModel model, Instant now) {
        apply(request, community, model, now);
    }

    /**
     * Ayarları değiştirir. Hedef değiştiyse eski durum artık geçersizdir. Son okunan değerler ancak
     * başka bir yerden okunacaksa silinir: susan cihazın bekleme süresini uzatan onları kaybetmez.
     * Son cevabın ve ilk hatanın saati de öyledir, yeni ayarın çalıştığını eski ayar kanıtlamaz.
     *
     * @param newCommunity yazılan ya da kayıtlı olan community, SNMP değilse null
     */
    void apply(DeviceRequest request, Secret newCommunity, DeviceModel newModel, Instant now) {
        CheckTarget oldTarget = protocol == null ? null : target();
        Long oldModelId = getModelId();
        CheckTarget target = request.target().toTarget(newCommunity);
        name = request.name().strip();
        address = target.address();
        protocol = target.protocol();
        port = target.port();
        unitId = target.unitId();
        community = newCommunity;
        timeoutMs = target.timeoutMs();
        intervalSeconds = request.intervalSeconds();
        latencyWarnMs = request.latencyWarnMs();
        enabled = request.enabled();
        if (!enabled || !target.equals(oldTarget)) {
            forgetState();
        }
        model = newModel;
        boolean newSource = oldTarget == null || !target.sameSource(oldTarget);
        if (newSource) {
            lastAnsweredAt = null;
            firstFailedAt = null;
        }
        if (newSource || !Objects.equals(oldModelId, getModelId())) {
            lastValues = null;
            lastReadAt = null;
        }
        nextCheckAt = now;
    }

    private void forgetState() {
        state = null;
        consecutiveFailures = 0;
        lastCheckedAt = null;
        lastLatencyMs = null;
        lastReason = null;
        lastPingReplied = null;
        lastDetail = null;
    }

    public CheckTarget target() {
        String plain = community == null ? null : community.plain();
        return new CheckTarget(address, protocol, port, unitId, plain, Duration.ofMillis(timeoutMs));
    }

    public void record(CheckOutcome outcome, Instant now) {
        StateMachine.Step next = StateMachine.next(state, consecutiveFailures, outcome, latencyWarnMs);
        state = next.state();
        consecutiveFailures = next.failures();
        lastCheckedAt = now;
        if (outcome.readable()) { // kendi arızasını bildiren cihaz da cevap vermiştir
            lastAnsweredAt = now;
        } else if (!OURS.contains(outcome.reason()) && !silent()) {
            firstFailedAt = now;
        }
        lastLatencyMs = outcome.latencyMs();
        lastReason = outcome.reason();
        lastPingReplied = outcome.pingReplied();
        lastDetail = outcome.detail();
        nextCheckAt = now.plusSeconds(intervalSeconds);
    }

    /** Son cevabından sonra bir hatası zaten yazıldı mı? */
    private boolean silent() {
        return firstFailedAt != null && (lastAnsweredAt == null || firstFailedAt.isAfter(lastAnsweredAt));
    }

    /** Cihaza erişilemezse çağrılmaz, son okunan değerler saatiyle birlikte ekranda kalır. */
    void recordValues(List<PointValue> values, Instant now) {
        lastValues = values;
        lastReadAt = now;
    }

    /** Modelde yalnızca adlar ya da birimler değişti, okunan değerler hâlâ geçerli. */
    void relabelValues() {
        List<ModelPoint> points = points();
        if (lastValues != null && lastValues.size() == points.size()) {
            lastValues = IntStream.range(0, points.size())
                    .mapToObj(i -> lastValues.get(i).relabelled(points.get(i)))
                    .toList();
        }
    }

    /** Modelin okunacak değerleri, modeli yoksa boş liste */
    List<ModelPoint> points() {
        return model == null ? List.of() : model.getPoints();
    }

    public Long getId() {
        return id;
    }

    public Long getModelId() {
        return model == null ? null : model.getId();
    }

    /** Hiç okunmadıysa null */
    public List<PointValue> getLastValues() {
        return lastValues;
    }

    public Instant getLastReadAt() {
        return lastReadAt;
    }

    /** Şimdiki ayarıyla hiç cevap vermediyse null */
    public Instant getLastAnsweredAt() {
        return lastAnsweredAt;
    }

    /** Son kopmanın ilk hatası. Düzelen cihazda da kalır, hiç hata olmadıysa null */
    public Instant getFirstFailedAt() {
        return firstFailedAt;
    }

    public String getName() {
        return name;
    }

    public String getAddress() {
        return address;
    }

    public Protocol getProtocol() {
        return protocol;
    }

    public Integer getPort() {
        return port;
    }

    public Integer getUnitId() {
        return unitId;
    }

    Secret getCommunity() {
        return community;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }

    public int getIntervalSeconds() {
        return intervalSeconds;
    }

    public Integer getLatencyWarnMs() {
        return latencyWarnMs;
    }

    public boolean isEnabled() {
        return enabled;
    }

    public DeviceState getState() {
        return state;
    }

    public int getConsecutiveFailures() {
        return consecutiveFailures;
    }

    public Instant getLastCheckedAt() {
        return lastCheckedAt;
    }

    public Double getLastLatencyMs() {
        return lastLatencyMs;
    }

    public Reason getLastReason() {
        return lastReason;
    }

    public Boolean getLastPingReplied() {
        return lastPingReplied;
    }

    public String getLastDetail() {
        return lastDetail;
    }
}
