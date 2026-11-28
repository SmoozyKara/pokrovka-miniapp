package main

import (
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

type adminShow struct {
	ID          int64  `json:"id"`
	Slug        string `json:"slug"`
	Title       string `json:"title"`
	Description string `json:"description"`
	PosterURL   string `json:"posterUrl"`
	Duration    int    `json:"duration"`
	Age         int    `json:"age"`
	Stage       string `json:"stage"`
	Tags        string `json:"tags"`
	Director    string `json:"director"`
	Cast        string `json:"cast"`
	Hidden      bool   `json:"hidden"`
	Demo        bool   `json:"demo"`
}

type adminPerformance struct {
	ID          int64  `json:"id"`
	DateTime    string `json:"dateTime"`
	Stage       string `json:"stage"`
	Price       int64  `json:"price"`
	Status      string `json:"status"`
	TicketEmbed string `json:"ticketEmbed"`
	TicketURL   string `json:"ticketUrl"`
}

func adminID(r *http.Request, name string) int64 {
	id, _ := strconv.ParseInt(chi.URLParam(r, name), 10, 64)
	return id
}

func adminMutation(w http.ResponseWriter, result sql.Result, err error) {
	if err != nil {
		catalogFailure(w, err)
		return
	}
	count, err := result.RowsAffected()
	if err != nil {
		catalogFailure(w, err)
	} else if count == 0 {
		catalogError(w, 404, "Запись не найдена")
	} else {
		w.WriteHeader(204)
	}
}

func (a *adminAPI) shows(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.QueryContext(r.Context(), `SELECT id,slug,title,description,poster_url,duration_minutes,age,stage,tags,director,"cast",is_hidden,is_demo
		FROM shows ORDER BY title,id`)
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer rows.Close()
	items := make([]adminShow, 0)
	for rows.Next() {
		var item adminShow
		var tags string
		if err := rows.Scan(&item.ID, &item.Slug, &item.Title, &item.Description, &item.PosterURL, &item.Duration, &item.Age, &item.Stage, &tags, &item.Director, &item.Cast, &item.Hidden, &item.Demo); err != nil {
			catalogFailure(w, err)
			return
		}
		var list []string
		if err := json.Unmarshal([]byte(tags), &list); err != nil {
			catalogFailure(w, err)
			return
		}
		item.Tags = strings.Join(list, ", ")
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		catalogFailure(w, err)
		return
	}
	catalogJSON(w, 200, items)
}

var posterPath = regexp.MustCompile(`^/uploads/[a-f0-9]{64}\.(jpg|png)$`)

func (a *adminAPI) saveShow(w http.ResponseWriter, r *http.Request) {
	var item adminShow
	if !readAdminJSON(w, r, &item) {
		return
	}
	item.Title = strings.TrimSpace(item.Title)
	if item.Title == "" || len(item.Title) > 400 || len(item.Description) > 30000 ||
		len(item.Stage) > 300 || len(item.Tags) > 1000 || len(item.Director) > 500 || len(item.Cast) > 2000 ||
		item.Duration < 1 || item.Duration > 1440 || item.Age < 0 || item.Age > 18 ||
		(item.PosterURL != "" && !posterPath.MatchString(item.PosterURL)) {
		catalogError(w, 400, "Проверьте название, длительность, возраст и постер")
		return
	}
	tags := make([]string, 0)
	for _, tag := range strings.Split(item.Tags, ",") {
		if tag = strings.TrimSpace(tag); tag != "" {
			tags = append(tags, tag)
		}
	}
	tagsJSON, _ := json.Marshal(tags)
	args := []any{item.Title, item.Description, item.PosterURL, item.Duration, item.Age, item.Stage, string(tagsJSON), item.Director, item.Cast, item.Hidden}
	if r.Method == http.MethodPost {
		args = append(args, "spectacle-"+hex.EncodeToString(randBytes()[:8]))
		result, err := a.db.ExecContext(r.Context(), `INSERT INTO shows(title,description,poster_url,duration_minutes,age,stage,tags,director,"cast",is_hidden,slug)
			VALUES (?,?,?,?,?,?,?,?,?,?,?)`, args...)
		if err != nil {
			catalogFailure(w, err)
			return
		}
		id, err := result.LastInsertId()
		if err != nil {
			catalogFailure(w, err)
			return
		}
		catalogJSON(w, 201, map[string]int64{"id": id})
		return
	}
	result, err := a.db.ExecContext(r.Context(), `UPDATE shows SET title=?,description=?,poster_url=?,duration_minutes=?,age=?,stage=?,tags=?,director=?,"cast"=?,is_hidden=? WHERE id=?`, append(args, adminID(r, "showID"))...)
	adminMutation(w, result, err)
}

func (a *adminAPI) deleteShow(w http.ResponseWriter, r *http.Request) {
	result, err := a.db.ExecContext(r.Context(), "DELETE FROM shows WHERE id=?", adminID(r, "showID"))
	adminMutation(w, result, err)
}

const adminDate = "2006-01-02T15:04"

func (a *adminAPI) performances(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.QueryContext(r.Context(), `SELECT id,starts_at,stage,price_kopecks,status,ticket_embed,ticket_url
		FROM performances WHERE show_id=? ORDER BY starts_at,id`, adminID(r, "showID"))
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer rows.Close()
	items := make([]adminPerformance, 0)
	for rows.Next() {
		var item adminPerformance
		var starts int64
		if err := rows.Scan(&item.ID, &starts, &item.Stage, &item.Price, &item.Status, &item.TicketEmbed, &item.TicketURL); err != nil {
			catalogFailure(w, err)
			return
		}
		item.DateTime = time.Unix(starts, 0).In(moscow).Format(adminDate)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		catalogFailure(w, err)
		return
	}
	catalogJSON(w, 200, items)
}

func (a *adminAPI) savePerformance(w http.ResponseWriter, r *http.Request) {
	var p adminPerformance
	if !readAdminJSON(w, r, &p) {
		return
	}
	starts, err := time.ParseInLocation(adminDate, p.DateTime, moscow)
	if err != nil || starts.Year() < 2000 || starts.Year() > 2100 || p.Price < 0 || p.Price > 100000000 ||
		len(p.Stage) > 300 || (p.Status != "available" && p.Status != "limited" && p.Status != "sold_out") {
		catalogError(w, 400, "Проверьте дату, время, цену и статус сеанса")
		return
	}
	p.TicketEmbed = strings.TrimSpace(p.TicketEmbed)
	p.TicketURL = strings.TrimSpace(p.TicketURL)
	html := strings.HasPrefix(p.TicketEmbed, "<")
	if len(p.TicketEmbed) > 64<<10 || len(p.TicketURL) > 4096 ||
		(p.TicketURL != "" && !a.provider.allowed(p.TicketURL)) ||
		(p.TicketEmbed != "" && !html && !a.provider.allowed(p.TicketEmbed)) || (html && p.TicketURL == "") {
		catalogError(w, 400, "Укажите HTTPS-адрес с разрешённого домена. Для HTML нужна прямая ссылка на покупку.")
		return
	}
	args := []any{starts.Unix(), p.Stage, p.Price, p.Status, p.TicketEmbed, p.TicketURL, adminID(r, "showID")}
	query := `INSERT INTO performances(starts_at,stage,price_kopecks,status,ticket_embed,ticket_url,show_id)
		SELECT ?,?,?,?,?,?,id FROM shows WHERE id=?`
	if r.Method == http.MethodPut {
		query = `UPDATE performances SET starts_at=?,stage=?,price_kopecks=?,status=?,ticket_embed=?,ticket_url=? WHERE show_id=? AND id=?`
		args = append(args, adminID(r, "id"))
	}
	result, err := a.db.ExecContext(r.Context(), query, args...)
	adminMutation(w, result, err)
}

func (a *adminAPI) deletePerformance(w http.ResponseWriter, r *http.Request) {
	result, err := a.db.ExecContext(r.Context(), "DELETE FROM performances WHERE show_id=? AND id=?", adminID(r, "showID"), adminID(r, "id"))
	adminMutation(w, result, err)
}
