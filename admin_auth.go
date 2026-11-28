package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const adminCookie = "pokrovka_admin"
const sessionLifetime = 12 * time.Hour

type adminAPI struct {
	db       *sql.DB
	uploads  string
	secure   bool
	provider embedTicketProvider
	loginMu  sync.Mutex
	window   time.Time
	attempts int
}

func bootstrapAdmin(ctx context.Context, db *sql.DB) error {
	var exists bool
	if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM admins WHERE id=1)").Scan(&exists); err != nil || exists {
		return err
	}
	login, password := os.Getenv("ADMIN_USERNAME"), os.Getenv("ADMIN_PASSWORD")
	if login == "" && password == "" {
		return nil
	}
	if len(login) == 0 || len(login) > 80 || len(password) < 12 || len(password) > 72 {
		return fmt.Errorf("ADMIN_USERNAME обязателен, ADMIN_PASSWORD должен содержать от 12 до 72 байт")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx, "INSERT OR IGNORE INTO admins(id, username, password_hash) VALUES (1, ?, ?)", login, string(hash))
	return err
}

func tokenHash(raw string) string {
	digest := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(digest[:])
}

func readAdminJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 128<<10)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(dst) != nil || decoder.Decode(new(any)) != io.EOF {
		catalogError(w, 400, "Некорректные данные формы")
		return false
	}
	return true
}

func (a *adminAPI) allowLogin() bool {
	a.loginMu.Lock()
	defer a.loginMu.Unlock()
	now := time.Now()
	if now.Sub(a.window) >= time.Minute {
		a.window, a.attempts = now, 0
	}
	if a.attempts >= 10 {
		return false
	}
	a.attempts++
	return true
}

func (a *adminAPI) setSessionCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: adminCookie, Value: value, Path: "/api/admin", HttpOnly: true,
		Secure: a.secure, SameSite: http.SameSiteStrictMode, MaxAge: maxAge})
}

func (a *adminAPI) login(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("X-Admin-Login") != "1" {
		catalogError(w, 403, "Запрос отклонён")
		return
	}
	if !a.allowLogin() {
		w.Header().Set("Retry-After", "60")
		catalogError(w, 429, "Слишком много попыток. Повторите через минуту.")
		return
	}
	var credentials struct{ Username, Password string }
	if !readAdminJSON(w, r, &credentials) {
		return
	}
	ctx := r.Context()
	var username, hash string
	err := a.db.QueryRowContext(ctx, "SELECT username,password_hash FROM admins WHERE id=1").Scan(&username, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		catalogError(w, 503, "Вход не настроен. Обратитесь к администратору сервера.")
		return
	}
	if err != nil {
		catalogFailure(w, err)
		return
	}
	if len(credentials.Password) > 72 || bcrypt.CompareHashAndPassword([]byte(hash), []byte(credentials.Password)) != nil || username != credentials.Username {
		catalogError(w, 401, "Неверный логин или пароль")
		return
	}
	raw := hex.EncodeToString(randBytes())
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM admin_sessions WHERE expires_at <= ?", time.Now().Unix()); err == nil {
		if cookie, cookieErr := r.Cookie(adminCookie); cookieErr == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM admin_sessions WHERE token_hash = ?", tokenHash(cookie.Value))
		}
	}
	if err == nil {
		var inserted sql.Result
		inserted, err = tx.ExecContext(ctx, `INSERT INTO admin_sessions(token_hash, admin_id, expires_at)
			SELECT ?,id,? FROM admins WHERE id=1 AND CAST(password_hash AS TEXT)=?`, tokenHash(raw), time.Now().Add(sessionLifetime).Unix(), hash)
		if err == nil {
			var count int64
			count, err = inserted.RowsAffected()
			if err == nil && count == 0 {
				catalogError(w, 401, "Пароль изменился. Войдите заново.")
				return
			}
		}
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		catalogFailure(w, err)
		return
	}
	a.setSessionCookie(w, raw, int(sessionLifetime.Seconds()))
	catalogJSON(w, 200, map[string]string{"csrf": tokenHash("csrf:" + raw)})
}

func randBytes() []byte {
	data := make([]byte, 32)
	rand.Read(data)
	return data
}

func (a *adminAPI) requireSession(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		cookie, err := r.Cookie(adminCookie)
		if err != nil || len(cookie.Value) != 64 {
			catalogError(w, 401, "Войдите в личный кабинет")
			return
		}
		var exists bool
		err = a.db.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires_at>?)", tokenHash(cookie.Value), time.Now().Unix()).Scan(&exists)
		if err != nil {
			catalogFailure(w, err)
			return
		}
		if !exists {
			catalogError(w, 401, "Войдите в личный кабинет")
			return
		}
		if r.Method != http.MethodGet && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CSRF-Token")), []byte(tokenHash("csrf:"+cookie.Value))) != 1 {
			catalogError(w, 403, "Обновите страницу и повторите действие")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *adminAPI) session(w http.ResponseWriter, r *http.Request) {
	cookie, _ := r.Cookie(adminCookie)
	catalogJSON(w, 200, map[string]string{"csrf": tokenHash("csrf:" + cookie.Value)})
}

func (a *adminAPI) logout(w http.ResponseWriter, r *http.Request) {
	cookie, _ := r.Cookie(adminCookie)
	if _, err := a.db.ExecContext(r.Context(), "DELETE FROM admin_sessions WHERE token_hash=?", tokenHash(cookie.Value)); err != nil {
		catalogFailure(w, err)
		return
	}
	a.setSessionCookie(w, "", -1)
	w.WriteHeader(204)
}
