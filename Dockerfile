# Stage 1: Build React/TypeScript SPA
FROM node:22-alpine AS frontend-build
WORKDIR /src/web

# Cache npm dependencies separately
COPY src/web/package.json src/web/package-lock.json* ./
RUN npm ci

COPY src/web/ ./
RUN npm run build

# Stage 2: Build ASP.NET Core (.NET 9) server + Vela.DbMigrator
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS backend-build
WORKDIR /src

# Cache NuGet restore separately
COPY Vela.sln ./
COPY src/Vela.Server/Vela.Server.csproj src/Vela.Server/
COPY src/Vela.DbMigrator/Vela.DbMigrator.csproj src/Vela.DbMigrator/
RUN dotnet restore src/Vela.Server/Vela.Server.csproj && \
    dotnet restore src/Vela.DbMigrator/Vela.DbMigrator.csproj

COPY src/Vela.Server/ src/Vela.Server/
COPY src/Vela.DbMigrator/ src/Vela.DbMigrator/
COPY --from=frontend-build /src/web/dist/ src/Vela.Server/wwwroot/

RUN dotnet publish src/Vela.Server/Vela.Server.csproj -c Release -o /app/publish --no-restore && \
    dotnet publish src/Vela.DbMigrator/Vela.DbMigrator.csproj -c Release -o /app/migrator --no-restore

# Stage 3: Minimal non-root runtime image (contains both Server and DbMigrator)
FROM mcr.microsoft.com/dotnet/aspnet:9.0-alpine AS runtime
WORKDIR /app

# Create non-root user (UID/GID 10001)
RUN addgroup -g 10001 -S vela && adduser -u 10001 -S vela -G vela

COPY --from=backend-build /app/publish ./
COPY --from=backend-build /app/migrator ./migrator/

ENV ASPNETCORE_URLS=http://+:8080 \
    DOTNET_EnableDiagnostics=0

EXPOSE 8080

USER 10001:10001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --spider -q http://127.0.0.1:8080/healthz || exit 1

ENTRYPOINT ["dotnet", "/app/Vela.Server.dll"]
