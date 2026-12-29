FROM docker.io/library/node:22-bookworm-slim AS web
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts --no-fund
COPY frontend/ ./
RUN npm run build

FROM docker.io/library/golang:1.27-alpine AS server
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /streamtitle .

# No shell and no package manager, runs as an ordinary user
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /streamtitle /streamtitle
COPY --from=web /web/out /web
ENV WEB_DIR=/web
EXPOSE 3001
ENTRYPOINT ["/streamtitle"]
