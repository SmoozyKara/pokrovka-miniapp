package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
)

const (
	demoRows        = 4
	demoSeatsPerRow = 5
)

type demoSeat struct {
	ID        int  `json:"id"`
	Row       int  `json:"row"`
	Number    int  `json:"number"`
	Available bool `json:"available"`
}

func demoSeats(status string) []demoSeat {
	seats := make([]demoSeat, 0, demoRows*demoSeatsPerRow)
	for row := 1; row <= demoRows; row++ {
		for number := 1; number <= demoSeatsPerRow; number++ {
			id := (row-1)*demoSeatsPerRow + number
			available := (status == "available" && id%4 != 0) ||
				(status == "limited" && (id%4 == 1 || id == 6))
			seats = append(seats, demoSeat{ID: id, Row: row, Number: number, Available: available})
		}
	}
	return seats
}

func confirmDemoOrder(db *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !viewerAction(w, r) {
			return
		}
		id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
		if err != nil || id <= 0 {
			catalogError(w, http.StatusNotFound, "Сеанс не найден")
			return
		}

		var order struct {
			SeatIDs  []int  `json:"seatIds"`
			Price    *int64 `json:"price"`
			StartsAt int64  `json:"startsAt"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, 2048)
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&order); err != nil || order.Price == nil || order.StartsAt <= 0 ||
			len(order.SeatIDs) == 0 || len(order.SeatIDs) > demoRows*demoSeatsPerRow ||
			decoder.Decode(new(any)) != io.EOF {
			catalogError(w, http.StatusBadRequest, "Проверьте данные заказа")
			return
		}

		var status string
		var startsAt, price int64
		err = db.QueryRowContext(r.Context(), `SELECT p.status, p.starts_at, p.price_kopecks
			FROM performances p JOIN shows s ON s.id = p.show_id
			WHERE p.id = ? AND p.starts_at >= ? AND s.is_hidden = 0 AND s.is_demo = 1`,
			id, time.Now().Unix()).Scan(&status, &startsAt, &price)
		if errors.Is(err, sql.ErrNoRows) {
			catalogError(w, http.StatusNotFound, "Демонстрационный сеанс недоступен")
			return
		}
		if err != nil {
			catalogFailure(w, err)
			return
		}
		if *order.Price != price || order.StartsAt != startsAt {
			catalogError(w, http.StatusConflict, "Дата или цена сеанса изменилась")
			return
		}

		seats := demoSeats(status)
		selected := make(map[int]bool, len(order.SeatIDs))
		for _, seatID := range order.SeatIDs {
			if seatID <= 0 || seatID > len(seats) || selected[seatID] {
				catalogError(w, http.StatusBadRequest, "Проверьте выбранные места")
				return
			}
			if !seats[seatID-1].Available {
				catalogError(w, http.StatusConflict, "Одно из выбранных мест недоступно")
				return
			}
			selected[seatID] = true
		}
		// Подтверждение проверяет выбор без бронирования мест и изменения данных.
		catalogJSON(w, http.StatusOK, map[string]int64{"total": price * int64(len(selected))})
	}
}
