import type { INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NodeEnvironment } from "../../config/environment.schema";

export function setupSwaggerDocumentation(app: INestApplication, nodeEnv: NodeEnvironment): void {
  if (nodeEnv === "production") {
    return;
  }

  const config = new DocumentBuilder()
    .setTitle("CareCircle API")
    .setDescription("CareCircle family medication reminder and coordination API.")
    .setVersion("1.0.0")
    .addServer("/", "Current host")
    .addTag("Health", "Liveness and database readiness.")
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document, {
    useGlobalPrefix: false,
    swaggerUiEnabled: true,
    raw: ["json"],
    jsonDocumentUrl: "api/docs-json",
  });
}
