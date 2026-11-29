package io.dataatlas.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "ingestion_runs")
public class IngestionRunEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 32)
    private String dataset;

    @Column(nullable = false, length = 24)
    private String status;

    @Column(name = "spain_rows", nullable = false)
    private int spainRows;

    @Column(name = "europe_rows", nullable = false)
    private int europeRows;

    @Column(name = "duration_ms", nullable = false)
    private double durationMs;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String details;

    @Column(name = "synced_at", nullable = false)
    private Instant syncedAt = Instant.now();

    public Long getId() {
        return id;
    }

    public String getDataset() {
        return dataset;
    }

    public void setDataset(String dataset) {
        this.dataset = dataset;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public int getSpainRows() {
        return spainRows;
    }

    public void setSpainRows(int spainRows) {
        this.spainRows = spainRows;
    }

    public int getEuropeRows() {
        return europeRows;
    }

    public void setEuropeRows(int europeRows) {
        this.europeRows = europeRows;
    }

    public double getDurationMs() {
        return durationMs;
    }

    public void setDurationMs(double durationMs) {
        this.durationMs = durationMs;
    }

    public String getDetails() {
        return details;
    }

    public void setDetails(String details) {
        this.details = details;
    }

    public Instant getSyncedAt() {
        return syncedAt;
    }

    public void setSyncedAt(Instant syncedAt) {
        this.syncedAt = syncedAt;
    }
}
