package io.dataatlas.web;

import io.dataatlas.client.PythonEngineClient;
import io.dataatlas.dto.EngineDtos.CopilotAskPayload;
import io.dataatlas.dto.EngineDtos.CopilotAskResponse;
import io.dataatlas.dto.EngineDtos.CopilotStatusResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/agent")
public class CopilotController {

    private final PythonEngineClient engineClient;

    public CopilotController(PythonEngineClient engineClient) {
        this.engineClient = engineClient;
    }

    @GetMapping("/status")
    public CopilotStatusResponse status(HttpServletRequest request) {
        return engineClient.getCopilotStatus(resolveClientId(request));
    }

    @PostMapping("/ask")
    public CopilotAskResponse ask(
            @Valid @RequestBody AskBody body,
            @RequestHeader(value = "X-OpenRouter-Key", required = false) String byokKey,
            HttpServletRequest request
    ) {
        return engineClient.askCopilot(
                new CopilotAskPayload(body.question(), body.scope(), body.model()),
                byokKey,
                resolveClientId(request)
        );
    }

    private static String resolveClientId(HttpServletRequest req) {
        String hdr = req.getHeader("X-Client-Id");
        if (hdr != null && !hdr.isBlank()) {
            return hdr.trim();
        }
        String realIp = req.getHeader("X-Real-IP");
        if (realIp != null && !realIp.isBlank()) {
            return realIp.trim();
        }
        return req.getRemoteAddr() != null ? req.getRemoteAddr() : "anonymous";
    }

    public record AskBody(
            @NotBlank @Size(min = 3, max = 600) String question,
            @NotBlank @Pattern(regexp = "^(spain_ccaa|europe)$") String scope,
            @Size(max = 120) String model
    ) {}
}
