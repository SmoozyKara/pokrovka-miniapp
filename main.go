package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
)

// Сначала собирается frontend: его файлы входят в серверный бинарь.
//
//go:embed all:frontend/dist
var assets embed.FS

func main() {
	static, err := fs.Sub(assets, "frontend/dist")
	if err != nil {
		log.Fatal(err)
	}
	index, err := fs.ReadFile(static, "index.html")
	if err != nil {
		log.Fatal(err)
	}
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "data/pokrovka.db"
	}
	startup, cancelStartup := context.WithTimeout(context.Background(), 20*time.Second)
	db, err := openDatabase(startup, dbPath, os.Getenv("DEMO_SEED") == "1")
	cancelStartup()
	if err != nil {
		log.Fatalf("Не удалось открыть базу данных: %v", err)
	}
	defer db.Close()

	provider, err := newEmbedTicketProvider(os.Getenv("TICKET_ORIGINS"))
	if err != nil {
		log.Fatal(err)
	}

	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	uploads := os.Getenv("UPLOADS_PATH")
	if uploads == "" {
		uploads = "uploads"
	}
	startup, cancelStartup = context.WithTimeout(context.Background(), 10*time.Second)
	err = bootstrapAdmin(startup, db)
	cancelStartup()
	if err != nil {
		log.Fatalf("Не удалось настроить администратора: %v", err)
	}
	admin := &adminAPI{db: db, uploads: uploads, provider: provider, secure: !strings.HasPrefix(addr, "127.0.0.1:")}

	r := chi.NewRouter()
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
			next.ServeHTTP(w, req)
		})
	})
	r.Get("/api/settings", getTheaterSettings(db))
	r.Get("/api/show-months", listShowMonths(db))
	r.Get("/api/shows", listShows(db))
	r.Get("/api/shows/{slug}", getShow(db, provider, false))
	r.Route("/api/admin", admin.routes)
	r.Get("/uploads/{file}", admin.poster)
	r.Post("/api/shows/{slug}/view", showView(db))
	r.Post("/api/performances/{id}/buy", buyTicket(db, provider))
	r.Post("/api/performances/{id}/demo-order", confirmDemoOrder(db))
	r.Get("/api/health", func(w http.ResponseWriter, req *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
	files := http.FileServer(http.FS(static))
	r.Get("/*", func(w http.ResponseWriter, req *http.Request) {
		name := strings.TrimPrefix(path.Clean(req.URL.Path), "/")
		if strings.HasPrefix(name, "api/") || name == "api" {
			http.NotFound(w, req)
			return
		}
		if name != "." && name != "index.html" {
			if info, err := fs.Stat(static, name); err == nil && !info.IsDir() {
				files.ServeHTTP(w, req)
				return
			}
		}
		if path.Ext(name) != "" && name != "index.html" {
			http.NotFound(w, req)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = w.Write(index)
	})
	server := &http.Server{Addr: addr, Handler: r, ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 15 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 60 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			log.Printf("Ошибка завершения сервера: %v", err)
		}
	}()
	log.Printf("Сервер слушает %s", addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
