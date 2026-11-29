package io.dataatlas.web;

import io.dataatlas.dto.ApiDtos.CreateSavedReportRequest;
import io.dataatlas.dto.ApiDtos.SavedReportView;
import io.dataatlas.service.SavedReportService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/reports")
public class SavedReportController {

    private final SavedReportService service;

    public SavedReportController(SavedReportService service) {
        this.service = service;
    }

    @GetMapping
    public List<SavedReportView> listAll() {
        return service.listAll();
    }

    @PostMapping
    @PreAuthorize("isAuthenticated()")
    @ResponseStatus(HttpStatus.CREATED)
    public SavedReportView create(Authentication auth, @Valid @RequestBody CreateSavedReportRequest req) {
        return service.create(auth.getName(), req);
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("isAuthenticated()")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(Authentication auth, @PathVariable Long id) {
        service.delete(auth.getName(), id);
    }
}
