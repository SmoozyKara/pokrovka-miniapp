FROM node:24-alpine AS frontend
WORKDIR /build/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM golang:1.26-alpine AS backend
WORKDIR /build
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY migrations ./migrations
COPY --from=frontend /build/frontend/dist ./frontend/dist
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /app .

FROM alpine:3.23
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 app \
    && mkdir /data /uploads && chown app:app /data /uploads
USER app
WORKDIR /app
COPY --from=backend /app ./server
ENV HTTP_ADDR=:8080 DB_PATH=/data/pokrovka.db UPLOADS_PATH=/uploads
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/api/health || exit 1
CMD ["./server"]
