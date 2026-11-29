package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
)

type showCard struct {
	Slug      string `json:"slug"`
	Title     string `json:"title"`
	Director  string `json:"director"`
	PosterURL string `json:"posterUrl"`
	Age       int    `json:"age"`
	Demo      bool   `json:"demo"`
	NextAt    int64  `json:"nextAt"`
	PriceFrom *int64 `json:"priceFrom"`
}

type performance struct {
	CanBuy   bool   `json:"canBuy"`
	ID       int64  `json:"id"`
	StartsAt int64  `json:"startsAt"`
	Stage    string `json:"stage"`
	Price    int64  `json:"price"`
	Status   string `json:"status"`
}

type showDetail struct {
	Slug         string        `json:"slug"`
	Title        string        `json:"title"`
	PosterURL    string        `json:"posterUrl"`
	Age          int           `json:"age"`
	Demo         bool          `json:"demo"`
	Description  string        `json:"description"`
	Duration     int           `json:"duration"`
	Stage        string        `json:"stage"`
	Tags         []string      `json:"tags"`
	Director     string        `json:"director"`
	Cast         string        `json:"cast"`
	Performances []performance `json:"performances"`
}

func catalogJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func catalogError(w http.ResponseWriter, status int, message string) {
	catalogJSON(w, status, map[string]string{"error": message})
}

func catalogFailure(w http.ResponseWriter, err error) {
	log.Printf("Ошибка API афиши: %v", err)
	catalogError(w, http.StatusInternalServerError, "Не удалось загрузить афишу")
}

func listShowMonths(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		now := time.Now().In(moscow)
		_, offset := now.Zone()
		rows, err := db.QueryContext(r.Context(), `SELECT DISTINCT strftime('%Y-%m',p.starts_at+?,'unixepoch') AS month
			FROM performances p JOIN shows s ON s.id=p.show_id
			WHERE s.is_hidden=0 AND p.starts_at>=? ORDER BY month`, offset, now.Unix())
		if err != nil {
			catalogFailure(w, err)
			return
		}
		defer rows.Close()
		months := make([]string, 0)
		for rows.Next() {
			var month string
			if err := rows.Scan(&month); err != nil {
				catalogFailure(w, err)
				return
			}
			months = append(months, month)
		}
		if err := rows.Err(); err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, http.StatusOK, months)
	}
}

func listShows(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := time.Now().Unix()
		var end int64 = 1<<63 - 1
		if month := r.URL.Query().Get("month"); month != "" {
			date, err := time.ParseInLocation("2006-01", month, moscow)
			if err != nil || date.Format("2006-01") != month {
				catalogError(w, http.StatusBadRequest, "Укажите месяц в формате ГГГГ-ММ")
				return
			}
			start = max(start, date.Unix())
			end = date.AddDate(0, 1, 0).Unix()
		}
		rows, err := db.QueryContext(r.Context(), `SELECT s.slug, s.title, s.director, s.poster_url, s.age, s.is_demo,
			MIN(p.starts_at), MIN(CASE WHEN p.status != 'sold_out' THEN p.price_kopecks END)
			FROM shows s JOIN performances p ON p.show_id = s.id
			WHERE s.is_hidden = 0 AND p.starts_at >= ? AND p.starts_at < ?
			GROUP BY s.id ORDER BY MIN(p.starts_at), s.id`, start, end)
		if err != nil {
			catalogFailure(w, err)
			return
		}
		defer rows.Close()
		shows := make([]showCard, 0)
		for rows.Next() {
			var s showCard
			if err := rows.Scan(&s.Slug, &s.Title, &s.Director, &s.PosterURL, &s.Age, &s.Demo, &s.NextAt, &s.PriceFrom); err != nil {
				catalogFailure(w, err)
				return
			}
			shows = append(shows, s)
		}
		if err := rows.Err(); err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, http.StatusOK, shows)
	}
}

func getShow(db *sql.DB, provider TicketProvider, preview bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		tx, err := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
		if err != nil {
			catalogFailure(w, err)
			return
		}
		defer tx.Rollback()
		var s showDetail
		var id int64
		var tags string
		err = tx.QueryRowContext(ctx, `SELECT id, slug, title, poster_url, age, is_demo,
			description, duration_minutes, stage, tags, director, "cast" FROM shows
			WHERE slug = ? AND (is_hidden = 0 OR ?)`, chi.URLParam(r, "slug"), preview).Scan(
			&id, &s.Slug, &s.Title, &s.PosterURL, &s.Age, &s.Demo, &s.Description,
			&s.Duration, &s.Stage, &tags, &s.Director, &s.Cast)
		if errors.Is(err, sql.ErrNoRows) {
			catalogError(w, http.StatusNotFound, "Спектакль не найден")
			return
		}
		if err != nil {
			catalogFailure(w, err)
			return
		}
		if err := json.Unmarshal([]byte(tags), &s.Tags); err != nil {
			catalogFailure(w, err)
			return
		}
		rows, err := tx.QueryContext(ctx, `SELECT id, starts_at, stage, price_kopecks, status, ticket_embed, ticket_url
			FROM performances WHERE show_id = ? AND starts_at >= ? ORDER BY starts_at, id`, id, time.Now().Unix())
		if err != nil {
			catalogFailure(w, err)
			return
		}
		defer rows.Close()
		s.Performances = make([]performance, 0)
		for rows.Next() {
			var p performance
			config := ticketConfig{Demo: s.Demo}
			if err := rows.Scan(&p.ID, &p.StartsAt, &p.Stage, &p.Price, &p.Status, &config.Embed, &config.URL); err != nil {
				catalogFailure(w, err)
				return
			}
			if p.Status != "sold_out" {
				_, p.CanBuy = provider.Resolve(config)
			}
			s.Performances = append(s.Performances, p)
		}
		if err := rows.Err(); err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, http.StatusOK, s)
	}
}
