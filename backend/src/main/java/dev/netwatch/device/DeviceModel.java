package dev.netwatch.device;

import jakarta.persistence.CollectionTable;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.OrderColumn;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

/** Cihaz modeli: o modelden hangi register'lar ya da OID'ler okunur? Bir kez yazılır, çok cihaz kullanır. */
@Entity
public class DeviceModel {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;

    @Enumerated(EnumType.STRING)
    private ModelKind kind;

    @ElementCollection
    @CollectionTable(name = "model_point", joinColumns = @JoinColumn(name = "model_id"))
    @OrderColumn(name = "position")
    private List<ModelPoint> points = new ArrayList<>();

    protected DeviceModel() {}

    DeviceModel(DeviceModelRequest request) {
        apply(request);
    }

    /** Okunacak yerler değiştiyse true döner: eskiden okunan değerler artık geçersizdir. */
    boolean apply(DeviceModelRequest request) {
        name = request.name().strip();
        kind = request.kind();
        List<ModelPoint> old = getPoints();
        List<ModelPoint> next = request.toPoints();
        if (!next.equals(old)) {
            points.clear();
            points.addAll(next);
        }
        return next.size() != old.size()
                || !IntStream.range(0, next.size()).allMatch(i -> next.get(i).sameSource(old.get(i)));
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public ModelKind getKind() {
        return kind;
    }

    public List<ModelPoint> getPoints() {
        return List.copyOf(points);
    }
}
