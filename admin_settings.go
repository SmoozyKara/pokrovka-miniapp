package main

import (
	"context"
	"database/sql"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

type theaterSettings struct {
	Name     string `json:"name"`
	Accent   string `json:"accent"`
	Footer   string `json:"footer"`
	Contacts string `json:"contacts"`
}

var accentPattern = regexp.MustCompile(`^#[a-fA-F0-9]{6}$`)

func loadTheaterSettings(ctx context.Context, db *sql.DB) (theaterSettings, error) {
	settings := theaterSettings{Name: "Покровка.Театр", Accent: "#ad283c"}
	rows, err := db.QueryContext(ctx, `SELECT key,value FROM settings
		WHERE key IN ('theater_name','theater_accent','theater_footer','theater_contacts')`)
	if err != nil {
		return settings, err
	}
	defer rows.Close()
	for rows.Next() {
		var key, value string
		if err := rows.Scan(&key, &value); err != nil {
			return settings, err
		}
		switch key {
		case "theater_name":
			settings.Name = value
		case "theater_accent":
			settings.Accent = value
		case "theater_footer":
			settings.Footer = value
		case "theater_contacts":
			settings.Contacts = value
		}
	}
	return settings, rows.Err()
}

func getTheaterSettings(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		settings, err := loadTheaterSettings(r.Context(), db)
		if err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, 200, settings)
	}
}

func (a *adminAPI) saveSettings(w http.ResponseWriter, r *http.Request) {
	var settings theaterSettings
	if !readAdminJSON(w, r, &settings) {
		return
	}
	settings.Name = strings.TrimSpace(settings.Name)
	settings.Footer = strings.TrimSpace(settings.Footer)
	settings.Contacts = strings.TrimSpace(settings.Contacts)
	settings.Accent = strings.ToLower(strings.TrimSpace(settings.Accent))
	if settings.Name == "" || utf8.RuneCountInString(settings.Name) > 80 ||
		utf8.RuneCountInString(settings.Footer) > 500 || utf8.RuneCountInString(settings.Contacts) > 500 ||
		!accentPattern.MatchString(settings.Accent) {
		catalogError(w, 400, "Проверьте название, цвет и длину текста")
		return
	}
	_, err := a.db.ExecContext(r.Context(), `INSERT INTO settings(key,value) VALUES
		('theater_name',?),('theater_accent',?),('theater_footer',?),('theater_contacts',?)
		ON CONFLICT(key) DO UPDATE SET value=excluded.value`,
		settings.Name, settings.Accent, settings.Footer, settings.Contacts)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	catalogJSON(w, 200, settings)
}

func (a *adminAPI) changePassword(w http.ResponseWriter, r *http.Request) {
	var input struct{ Current, Next string }
	if !readAdminJSON(w, r, &input) {
		return
	}
	if len(input.Next) < 12 || len(input.Next) > 72 || len(input.Current) > 72 || input.Next == input.Current {
		catalogError(w, 400, "Новый пароль должен отличаться от текущего и содержать от 12 до 72 байт")
		return
	}
	ctx := r.Context()
	var oldHash string
	if err := a.db.QueryRowContext(ctx, "SELECT password_hash FROM admins WHERE id=1").Scan(&oldHash); err != nil {
		catalogFailure(w, err)
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(oldHash), []byte(input.Current)); err != nil {
		catalogError(w, 400, "Текущий пароль неверен")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Next), bcrypt.DefaultCost)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, "UPDATE admins SET password_hash=? WHERE id=1 AND CAST(password_hash AS TEXT)=?", string(hash), oldHash)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	if count, err := result.RowsAffected(); err != nil {
		catalogFailure(w, err)
		return
	} else if count == 0 {
		catalogError(w, 409, "Пароль уже изменён. Войдите заново.")
		return
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM admin_sessions"); err != nil {
		catalogFailure(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		catalogFailure(w, err)
		return
	}
	a.setSessionCookie(w, "", -1)
	w.WriteHeader(204)
}

type showStats struct {
	ID     int64  `json:"id"`
	Title  string `json:"title"`
	Demo   bool   `json:"demo"`
	Views  int64  `json:"views"`
	Clicks int64  `json:"clicks"`
}

func (a *adminAPI) stats(w http.ResponseWriter, r *http.Request) {
	days := 7
	switch r.URL.Query().Get("days") {
	case "", "7":
	case "30":
		days = 30
	default:
		catalogError(w, 400, "Выберите период 7 или 30 дней")
		return
	}
	now := time.Now().In(moscow)
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, moscow).AddDate(0, 0, 1-days)
	rows, err := a.db.QueryContext(r.Context(), `WITH counts AS (
		SELECT show_id, SUM(kind='show_view') AS views, SUM(kind='buy_click') AS clicks
		FROM events WHERE created_at>=? AND created_at<=? GROUP BY show_id
	)
	SELECT s.id,s.title,s.is_demo,COALESCE(c.views,0),COALESCE(c.clicks,0)
	FROM shows s LEFT JOIN counts c ON c.show_id=s.id
	ORDER BY COALESCE(c.views,0) DESC,COALESCE(c.clicks,0) DESC,s.title,s.id`, start.Unix(), now.Unix())
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer rows.Close()
	items := make([]showStats, 0)
	for rows.Next() {
		var item showStats
		if err := rows.Scan(&item.ID, &item.Title, &item.Demo, &item.Views, &item.Clicks); err != nil {
			catalogFailure(w, err)
			return
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		catalogFailure(w, err)
		return
	}
	catalogJSON(w, 200, items)
}
