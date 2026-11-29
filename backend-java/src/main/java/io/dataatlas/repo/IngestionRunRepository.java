package io.dataatlas.repo;

import io.dataatlas.domain.IngestionRunEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IngestionRunRepository extends JpaRepository<IngestionRunEntity, Long> {
    List<IngestionRunEntity> findTop20ByOrderBySyncedAtDesc();
}
