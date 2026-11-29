package io.dataatlas.web;

import io.dataatlas.dto.ApiDtos.GeoLookupResult;
import io.dataatlas.dto.ApiDtos.RegionSummary;
import io.dataatlas.service.SpatialGeoService;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/geo")
public class SpatialGeoController {

    private final SpatialGeoService geoService;

    public SpatialGeoController(SpatialGeoService geoService) {
        this.geoService = geoService;
    }

    @GetMapping("/lookup")
    public GeoLookupResult lookupPoint(
            @RequestParam double lat,
            @RequestParam double lon
    ) {
        return geoService.lookupPoint(lat, lon)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "No tracked region contains coordinates (" + lat + ", " + lon + ")"
                ));
    }

    @GetMapping("/regions")
    public List<RegionSummary> listRegions(@RequestParam(defaultValue = "spain_ccaa") String scope) {
        return geoService.listRegions(scope);
    }
}
