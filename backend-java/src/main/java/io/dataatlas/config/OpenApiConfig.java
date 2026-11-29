package io.dataatlas.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.info.License;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class OpenApiConfig {

    @Bean
    public OpenAPI dataAtlasOpenApi() {
        return new OpenAPI().info(new Info()
                .title("DataAtlas Public Data & Spatial Intelligence API")
                .version("0.1.0")
                .description("Spring Boot 3.5 REST, GraphQL (@BatchMapping), PostGIS Spatial, and Security Gateway for DataAtlas.")
                .license(new License().name("MIT").url("https://opensource.org/licenses/MIT")));
    }
}
