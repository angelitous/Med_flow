import { buildDataSourceRegistry, getDataSourceDefinition } from "./catalog.js";

export function createDataSourceService() {
  return {
    handle(method, pathname) {
      if (!pathname.startsWith("/api/data-sources")) return null;
      if (method !== "GET") {
        return { status: 405, data: { error: { code: "METHOD_NOT_ALLOWED", message: "El registro de fuentes es de solo lectura." } } };
      }
      if (pathname === "/api/data-sources") {
        return { status: 200, data: buildDataSourceRegistry() };
      }
      const match = pathname.match(/^\/api\/data-sources\/([a-z0-9_-]+)$/);
      if (!match) return { status: 404, data: { error: { code: "NOT_FOUND", message: "Fuente de datos no encontrada." } } };
      const source = getDataSourceDefinition(match[1]);
      if (!source) return { status: 404, data: { error: { code: "NOT_FOUND", message: "Fuente de datos no encontrada." } } };
      return {
        status: 200,
        data: {
          ...source,
          accessStatus: source.accessClass === "CREDENTIALLED_RESEARCH" ? "CREDENTIALS_AND_DUA_REQUIRED" : "PUBLIC_SOURCE_ACCESS",
          connectionStatus: "NOT_CONNECTED",
          institutionalImportAllowed: false,
          clinicalCoreWritebackAllowed: false,
          modelTrainingStatus: "NOT_ASSESSED"
        }
      };
    }
  };
}
