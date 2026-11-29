package io.dataatlas.config;

import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "dataatlas")
public record AppProperties(
        String engineUrl,
        String jwtSecret,
        List<String> corsAllowedOrigins,
        RateLimitProperties rateLimit
) {
    public record RateLimitProperties(
            boolean enabled,
            int readPerMinute,
            int computePerMinute,
            int writePerMinute
    ) {}
}
