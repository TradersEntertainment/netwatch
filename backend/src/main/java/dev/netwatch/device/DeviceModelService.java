package dev.netwatch.device;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DeviceModelService {

    private final DeviceModelRepository models;
    private final DeviceRepository devices;

    DeviceModelService(DeviceModelRepository models, DeviceRepository devices) {
        this.models = models;
        this.devices = devices;
    }

    @Transactional(readOnly = true)
    public List<DeviceModelView> list() {
        return models.findAll(Sort.by("id")).stream().map(DeviceModelView::of).toList();
    }

    @Transactional
    public DeviceModelView create(DeviceModelRequest request) {
        requireFreeName(request, -1L);
        return DeviceModelView.of(models.saveAndFlush(new DeviceModel(request)));
    }

    /** Okunacak yerler değiştiyse bu modeli kullanan cihazlar hemen yeniden okunur, değişmediyse değerleri kalır. */
    @Transactional
    public DeviceModelView update(Long id, DeviceModelRequest request) {
        DeviceModel model = models.findForUpdate(id).orElseThrow(NotFoundException::model);
        requireFreeName(request, id);
        if (request.kind() != model.getKind() && devices.countUsing(id) > 0) {
            throw new InvalidFieldException("kind", "Bu modeli kullanan cihaz var, protokolü değiştirilemez");
        }
        if (model.apply(request)) {
            devices.forgetValues(id, Instant.now().truncatedTo(ChronoUnit.MICROS));
        } else {
            devices.findUsingForUpdate(id).forEach(Device::relabelValues);
        }
        return DeviceModelView.of(model);
    }

    @Transactional
    public void delete(Long id) {
        DeviceModel model = models.findForUpdate(id).orElseThrow(NotFoundException::model);
        long users = devices.countUsing(id);
        if (users > 0) {
            throw new ModelInUseException(users);
        }
        models.delete(model);
    }

    private void requireFreeName(DeviceModelRequest request, Long id) {
        if (models.existsByNameAndIdNot(request.name().strip(), id)) {
            throw new NameTakenException("Bu adda bir model var");
        }
    }
}
