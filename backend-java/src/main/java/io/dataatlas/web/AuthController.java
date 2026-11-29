package io.dataatlas.web;

import io.dataatlas.dto.ApiDtos.AuthMeResponse;
import io.dataatlas.dto.ApiDtos.DemoLoginResponse;
import io.dataatlas.security.JwtService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final JwtService jwtService;

    public AuthController(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @PostMapping("/demo-login")
    public DemoLoginResponse demoLogin() {
        String username = "demo-analyst";
        String token = jwtService.issueDemoToken(username);
        return new DemoLoginResponse(token, "Bearer", username, jwtService.getTokenTtlSeconds());
    }

    @GetMapping("/me")
    public AuthMeResponse me(Authentication authentication) {
        if (authentication == null || !authentication.isAuthenticated()) {
            return new AuthMeResponse(false, null);
        }
        return new AuthMeResponse(true, authentication.getName());
    }
}
