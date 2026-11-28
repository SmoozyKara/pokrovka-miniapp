package main

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type ticketConfig struct {
	Embed, URL string
	Demo       bool
}

type ticketWidget struct {
	FrameURL string `json:"frameUrl,omitempty"`
	HTML     string `json:"html,omitempty"`
	Fallback string `json:"fallback"`
	Demo     bool   `json:"demo"`
}

type TicketProvider interface {
	Resolve(ticketConfig) (ticketWidget, bool)
}

// Будущий провайдер реализует TicketProvider и подключается при создании маршрутов.
type futureTicketProvider struct{}

func (futureTicketProvider) Resolve(ticketConfig) (ticketWidget, bool) {
	return ticketWidget{}, false
}

type embedTicketProvider struct {
	origins []string
}

func ticketOrigin(raw string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Port() != "" {
		return "", false
	}
	for _, ch := range u.Hostname() {
		if !strings.ContainsRune("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-", ch) {
			return "", false
		}
	}
	return "https://" + strings.ToLower(u.Hostname()), true
}

func newEmbedTicketProvider(raw string) (embedTicketProvider, error) {
	var p embedTicketProvider
	for _, origin := range strings.Fields(raw) {
		normalized, ok := ticketOrigin(origin)
		if !ok || !strings.EqualFold(strings.TrimSuffix(origin, "/"), normalized) {
			return p, fmt.Errorf("TICKET_ORIGINS: укажите HTTPS-адреса без пути и порта")
		}
		p.origins = append(p.origins, normalized)
	}
	return p, nil
}

func (p embedTicketProvider) allowed(raw string) bool {
	origin, ok := ticketOrigin(raw)
	if !ok {
		return false
	}
	for _, allowed := range p.origins {
		if origin == allowed {
			return true
		}
	}
	return false
}

func (p embedTicketProvider) Resolve(config ticketConfig) (ticketWidget, bool) {
	if config.Demo {
		return ticketWidget{FrameURL: "/demo-ticket", Fallback: "/demo-ticket", Demo: true}, true
	}
	embed := strings.TrimSpace(config.Embed)
	fallback := strings.TrimSpace(config.URL)
	if p.allowed(embed) {
		if fallback == "" {
			fallback = embed
		}
		if p.allowed(fallback) {
			return ticketWidget{FrameURL: embed, Fallback: fallback}, true
		}
	}
	if strings.HasPrefix(embed, "<") && len(embed) <= 64*1024 && p.allowed(fallback) {
		sources := strings.Join(p.origins, " ")
		policy := "default-src 'none'; base-uri 'none'; script-src 'unsafe-inline' " + sources +
			"; style-src 'unsafe-inline' " + sources + "; frame-src " + sources +
			"; img-src data: " + sources + "; connect-src " + sources +
			"; font-src " + sources + "; form-action " + sources
		html := `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="` +
			policy + `"></head><body>` + embed + "</body></html>"
		return ticketWidget{HTML: html, Fallback: fallback}, true
	}
	if p.allowed(fallback) {
		return ticketWidget{Fallback: fallback}, true
	}
	return ticketWidget{}, false
}

func viewerAction(w http.ResponseWriter, r *http.Request) bool {
	if r.Header.Get("X-Pokrovka-Action") == "1" {
		return true
	}
	catalogError(w, http.StatusForbidden, "Запрос отклонён")
	return false
}

func showView(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !viewerAction(w, r) {
			return
		}
		result, err := db.ExecContext(r.Context(), `INSERT INTO events(show_id, kind, created_at)
			SELECT id, 'show_view', ? FROM shows WHERE slug = ? AND is_hidden = 0`,
			time.Now().Unix(), chi.URLParam(r, "slug"))
		if err != nil {
			catalogFailure(w, err)
			return
		}
		if count, err := result.RowsAffected(); err != nil {
			catalogFailure(w, err)
			return
		} else if count == 0 {
			catalogError(w, http.StatusNotFound, "Спектакль не найден")
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}
}

func buyTicket(db *sql.DB, provider TicketProvider) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !viewerAction(w, r) {
			return
		}
		id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
		if err != nil || id <= 0 {
			catalogError(w, http.StatusNotFound, "Сеанс не найден")
			return
		}
		ctx := r.Context()
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			catalogFailure(w, err)
			return
		}
		defer tx.Rollback()
		var showID int64
		var status string
		var config ticketConfig
		now := time.Now().Unix()
		err = tx.QueryRowContext(ctx, `SELECT s.id, s.is_demo, p.status, p.ticket_embed, p.ticket_url
			FROM performances p JOIN shows s ON s.id = p.show_id
			WHERE p.id = ? AND p.starts_at >= ? AND s.is_hidden = 0`, id, now).
			Scan(&showID, &config.Demo, &status, &config.Embed, &config.URL)
		if errors.Is(err, sql.ErrNoRows) {
			catalogError(w, http.StatusNotFound, "Сеанс не найден")
			return
		}
		if err != nil {
			catalogFailure(w, err)
			return
		}
		widget, ok := provider.Resolve(config)
		if !ok || status == "sold_out" {
			catalogError(w, http.StatusConflict, "Покупка на этот сеанс сейчас недоступна")
			return
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO events(show_id, performance_id, kind, created_at)
			VALUES (?, ?, 'buy_click', ?)`, showID, id, now); err != nil {
			catalogFailure(w, err)
			return
		}
		if err := tx.Commit(); err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, http.StatusOK, widget)
	}
}

func demoTicket(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'")
	_, _ = fmt.Fprint(w, `<!doctype html><html lang="ru"><meta charset="utf-8">
		<meta name="viewport" content="width=device-width,initial-scale=1">
		<title>Демо билетной системы</title><style>
		body{font:1rem/1.5 system-ui,sans-serif;margin:1rem;color:#222;background:#fbf6f0}
		</style><h1>Демо билетной системы</h1><p>Виджет открыт. Билеты здесь не продаются.</p></html>`)
}
