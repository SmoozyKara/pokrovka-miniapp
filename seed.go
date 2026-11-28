package main

import (
	"context"
	"database/sql"
	"time"
)

func seedDemo(ctx context.Context, tx *sql.Tx, today time.Time) error {
	result, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO settings(key, value) VALUES ('demo_seed_v1', '1')")
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		return err
	}

	shows := []struct {
		slug, title, description, tags string
		age, duration                  int
	}{
		{"light-in-the-window", "Свет в окне", "Каждую ночь в окне пустого дома горит свет. Двое соседей наконец решают выяснить, кто его зажигает.", `["Камерная драма"]`, 12, 90},
		{"last-tram", "Последний трамвай", "Три незнакомца садятся в последний трамвай и обнаруживают, что каждый едет в одно и то же прошлое.", `["Городская история"]`, 12, 100},
		{"paper-sea", "Бумажное море", "Девочка складывает из писем корабли и отправляет их на поиски пропавшего маяка.", `["Сказка"]`, 6, 65},
		{"silent-map", "Карта тишины", "Картограф возвращается в город детства и пытается нанести на карту места, которых больше нет.", `["Драма"]`, 16, 110},
		{"guest-for-tea", "Гость к чаю", "Семья ждёт важного гостя, но за стол садится незнакомец, который знает слишком много о каждом.", `["Комедия"]`, 12, 95},
		{"clockmakers-morning", "Утро часовщика", "Часовщик получает заказ починить часы, отсчитывающие одну и ту же минуту.", `["Притча"]`, 12, 85},
		{"mirror-room", "Зеркальная комната", "Актриса репетирует последнее выступление, когда её отражение впервые отказывается повторять текст.", `["Психологическая драма"]`, 16, 105},
		{"april-in-a-suitcase", "Апрель в чемодане", "На вокзале двое случайно меняются чемоданами и находят в них планы чужой весны.", `["Лирическая комедия"]`, 12, 90},
		{"bird-on-the-roof", "Птица на крыше", "Брат и сестра строят на крыше обсерваторию для птицы, которая прилетает только в дождь.", `["Семейный спектакль"]`, 6, 70},
		{"between-lines", "Между строк", "Редактор находит письмо, спрятанное в полях рукописи, и отправляется искать его адресата.", `["Мелодрама"]`, 16, 100},
	}
	for i, show := range shows {
		stage := "Основная сцена"
		if i%2 != 0 {
			stage = "Камерная сцена"
		}
		inserted, err := tx.ExecContext(ctx, `INSERT INTO shows
			(slug, title, description, duration_minutes, age, stage, tags, is_demo)
			VALUES (?, ?, ?, ?, ?, ?, ?, 1)`, show.slug, show.title, show.description, show.duration, show.age, stage, show.tags)
		if err != nil {
			return err
		}
		id, err := inserted.LastInsertId()
		if err != nil {
			return err
		}
		for j, status := range []string{"available", "limited", "sold_out"} {
			date := today.AddDate(0, 0, i+1+j*16)
			start := time.Date(date.Year(), date.Month(), date.Day(), 19-j*2, 30, 0, 0, moscow)
			if _, err := tx.ExecContext(ctx, `INSERT INTO performances
				(show_id, starts_at, stage, price_kopecks, status) VALUES (?, ?, ?, ?, ?)`,
				id, start.Unix(), stage, (900+i*100+j*200)*100, status); err != nil {
				return err
			}
		}
	}
	return nil
}
