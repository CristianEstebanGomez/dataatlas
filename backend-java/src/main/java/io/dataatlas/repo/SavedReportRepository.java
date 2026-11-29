package io.dataatlas.repo;

import io.dataatlas.domain.SavedReportEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SavedReportRepository extends JpaRepository<SavedReportEntity, Long> {
    List<SavedReportEntity> findAllByOrderByCreatedAtDesc();
}
