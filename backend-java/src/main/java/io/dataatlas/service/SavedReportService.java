package io.dataatlas.service;

import io.dataatlas.domain.SavedReportEntity;
import io.dataatlas.dto.ApiDtos.CreateSavedReportRequest;
import io.dataatlas.dto.ApiDtos.SavedReportView;
import io.dataatlas.repo.SavedReportRepository;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class SavedReportService {

    private final SavedReportRepository repository;

    public SavedReportService(SavedReportRepository repository) {
        this.repository = repository;
    }

    public List<SavedReportView> listAll() {
        return repository.findAllByOrderByCreatedAtDesc().stream()
                .map(SavedReportService::toView)
                .toList();
    }

    @Transactional
    public SavedReportView create(String username, CreateSavedReportRequest req) {
        SavedReportEntity entity = new SavedReportEntity();
        entity.setOwnerUsername(username);
        entity.setTitle(req.title().trim());
        entity.setScope(req.scope());
        entity.setXIndicator(req.xIndicator());
        entity.setYIndicator(req.yIndicator());
        entity.setChartType(req.chartType());
        entity.setTargetYear(req.targetYear());
        entity.setSqlQuery(req.sqlQuery() != null ? req.sqlQuery().trim() : null);
        entity.setNotes(req.notes() != null ? req.notes().trim() : null);
        return toView(repository.save(entity));
    }

    @Transactional
    public void delete(String username, Long id) {
        SavedReportEntity entity = repository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Report not found: " + id));
        if (!entity.getOwnerUsername().equals(username)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Not owner of saved report " + id);
        }
        repository.delete(entity);
    }

    private static SavedReportView toView(SavedReportEntity e) {
        return new SavedReportView(
                e.getId(),
                e.getOwnerUsername(),
                e.getTitle(),
                e.getScope(),
                e.getXIndicator(),
                e.getYIndicator(),
                e.getChartType(),
                e.getTargetYear(),
                e.getSqlQuery(),
                e.getNotes(),
                e.getCreatedAt()
        );
    }
}
