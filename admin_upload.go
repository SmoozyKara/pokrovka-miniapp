package main

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/go-chi/chi/v5"
)

func (a *adminAPI) uploadPoster(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 5<<20)
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		catalogError(w, 413, "Файл должен быть не больше 5 МБ")
		return
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || (format != "jpeg" && format != "png") || config.Width <= 0 || config.Height <= 0 ||
		config.Width > 4096 || config.Height > 4096 || config.Width*config.Height > 12000000 {
		catalogError(w, 400, "Загрузите JPEG или PNG до 4096 пикселей по стороне и до 12 мегапикселей")
		return
	}
	picture, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		catalogError(w, 400, "Не удалось прочитать изображение")
		return
	}
	extension := ".jpg"
	if format == "png" {
		extension = ".png"
	}
	name := tokenHash(string(raw)) + extension
	if err := os.MkdirAll(a.uploads, 0750); err != nil {
		catalogFailure(w, err)
		return
	}
	tmp, err := os.CreateTemp(a.uploads, "poster-*")
	if err != nil {
		catalogFailure(w, err)
		return
	}
	defer os.Remove(tmp.Name())
	if format == "png" {
		err = png.Encode(tmp, picture)
	} else {
		err = jpeg.Encode(tmp, picture, &jpeg.Options{Quality: 88})
	}
	closeErr := tmp.Close()
	if err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), filepath.Join(a.uploads, name))
	}
	if err != nil {
		catalogFailure(w, err)
		return
	}
	catalogJSON(w, 201, map[string]string{"posterUrl": "/uploads/" + name})
}

func (a *adminAPI) poster(w http.ResponseWriter, r *http.Request) {
	name := chi.URLParam(r, "file")
	if !posterPath.MatchString("/uploads/" + name) {
		http.NotFound(w, r)
		return
	}
	contentType := "image/jpeg"
	if strings.HasSuffix(name, ".png") {
		contentType = "image/png"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeFile(w, r, filepath.Join(a.uploads, name))
}

func (a *adminAPI) routes(r chi.Router) {
	r.Post("/login", a.login)
	r.Group(func(r chi.Router) {
		r.Use(a.requireSession)
		r.Get("/session", a.session)
		r.Post("/logout", a.logout)
		r.Get("/settings", getTheaterSettings(a.db))
		r.Put("/settings", a.saveSettings)
		r.Post("/password", a.changePassword)
		r.Get("/stats", a.stats)
		r.Get("/shows", a.shows)
		r.Post("/shows", a.saveShow)
		r.Put("/shows/{showID}", a.saveShow)
		r.Delete("/shows/{showID}", a.deleteShow)
		r.Get("/shows/{showID}/performances", a.performances)
		r.Post("/shows/{showID}/performances", a.savePerformance)
		r.Put("/shows/{showID}/performances/{id}", a.savePerformance)
		r.Delete("/shows/{showID}/performances/{id}", a.deletePerformance)
		r.Post("/poster", a.uploadPoster)
		r.Get("/preview/{slug}", getShow(a.db, a.provider, true))
	})
}
