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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/models")
class DeviceModelController {

    private final DeviceModelService service;

    DeviceModelController(DeviceModelService service) {
        this.service = service;
    }

    @GetMapping
    List<DeviceModelView> list() {
        return service.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    DeviceModelView create(@Valid @RequestBody DeviceModelRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    DeviceModelView update(@PathVariable Long id, @Valid @RequestBody DeviceModelRequest request) {
        return service.update(id, request);
    }

    /** Kullanan cihaz varsa silinmez. */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable Long id) {
        service.delete(id);
    }
}
