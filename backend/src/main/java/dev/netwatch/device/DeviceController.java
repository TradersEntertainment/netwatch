package dev.netwatch.device;

import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
class DeviceController {

    private static final int RESULT_COUNT = 30;

    private final DeviceService service;

    DeviceController(DeviceService service) {
        this.service = service;
    }

    @GetMapping("/devices")
    List<DeviceView> list() {
        return service.list();
    }

    @PostMapping("/devices")
    @ResponseStatus(HttpStatus.CREATED)
    DeviceView create(@Valid @RequestBody DeviceRequest request) {
        return service.create(request);
    }

    @PutMapping("/devices/{id}")
    DeviceView update(@PathVariable Long id, @Valid @RequestBody DeviceRequest request) {
        return service.update(id, request);
    }

    @DeleteMapping("/devices/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable Long id) {
        service.delete(id);
    }

    @GetMapping("/devices/{id}/results")
    List<ResultView> results(@PathVariable Long id) {
        return service.lastResults(id, RESULT_COUNT);
    }

    /** Kayıtlı cihazı hemen kontrol eder. */
    @PostMapping("/devices/{id}/check")
    DeviceView check(@PathVariable Long id) {
        return service.check(id);
    }

    /** Adres, port ve protokolü kaydetmeden dener. deviceId verilirse yazılmayan community o cihazınkidir. */
    @PostMapping("/check")
    ResultView tryOut(@Valid @RequestBody TargetRequest target, @RequestParam(required = false) Long deviceId) {
        return service.tryOut(target, deviceId);
    }

    /** Okuma testi: erişim tamamsa tek bir değer okur, kaydetmez. */
    @PostMapping("/read")
    ReadView read(@Valid @RequestBody ReadRequest request, @RequestParam(required = false) Long deviceId) {
        return service.read(request, deviceId);
    }
}
