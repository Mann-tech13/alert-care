import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NodeEnvironment } from "../../config/environment.schema";
import { webSessionClearCookiePolicy } from "../../modules/auth/sessions/web-session-cookie";
import { describeContracts } from "./swagger-contract";

export function setupSwaggerDocumentation(app: INestApplication, nodeEnv: NodeEnvironment): void {
  if (nodeEnv === "production") {
    return;
  }

  const config = new DocumentBuilder()
    .setTitle("CareCircle API")
    .setDescription("CareCircle family medication reminder and coordination API.")
    .setVersion("1.0.0")
    .addServer("/", "Current host")
    .addCookieAuth(
      webSessionClearCookiePolicy(nodeEnv).name,
      { type: "apiKey", description: "WEB HttpOnly cookie issued by OTP verification." },
      "webSession",
    )
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        description: "Android access credential. Send X-CareCircle-Transport: android.",
      },
      "androidBearer",
    )
    .addTag("Health", "Liveness and database readiness.")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  describeContracts(document);
  SwaggerModule.setup("api/docs", app, document, {
    useGlobalPrefix: false,
    swaggerUiEnabled: true,
    raw: ["json"],
    jsonDocumentUrl: "api/docs-json",
  });
}
