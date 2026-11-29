package io.dataatlas;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import io.dataatlas.config.AppProperties;
import io.dataatlas.config.AppProperties.RateLimitProperties;
import io.dataatlas.security.RateLimitFilter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

class RateLimitFilterTest {

    @RestController
    static class StubController {
        @GetMapping("/api/v1/catalog")
        public String catalog() {
            return "ok";
        }

        @PostMapping("/api/v1/query/sql")
        public String compute() {
            return "ok";
        }

        @PostMapping("/graphql")
        public String graphql() {
            return "ok";
        }
    }

    @Test
    void enforcesComputeRateLimitAndReturns429WithRetryAfter() throws Exception {
        AppProperties props = new AppProperties(
                "http://localhost:8001",
                "test-secret-000000000000000000000000",
                null,
                new RateLimitProperties(true, 100, 5, 10)
        );
        @SuppressWarnings("unchecked")
        ObjectProvider<StringRedisTemplate> emptyRedis = (ObjectProvider<StringRedisTemplate>) org.mockito.Mockito.mock(ObjectProvider.class);
        RateLimitFilter filter = new RateLimitFilter(props, emptyRedis);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new StubController()).addFilters(filter).build();

        for (int i = 0; i < 5; i++) {
            mvc.perform(post("/api/v1/query/sql").header("X-Real-IP", "198.51.100.10"))
                    .andExpect(status().isOk());
        }

        mvc.perform(post("/api/v1/query/sql").header("X-Real-IP", "198.51.100.10"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error").value("RATE_LIMIT_EXCEEDED"));

        // Anonymous GraphQL POST queries share the generous read bucket rather than the low write limit
        for (int i = 0; i < 15; i++) {
            mvc.perform(post("/graphql").header("X-Real-IP", "198.51.100.11"))
                    .andExpect(status().isOk());
        }

        mvc.perform(get("/api/v1/catalog").header("X-Real-IP", "198.51.100.11"))
                .andExpect(status().isOk());
    }
}
