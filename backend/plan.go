package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// The limits promised on the pricing page, enforced here because the browser cannot be trusted with them.
const (
	freeDailyGenerations = 5
	freeProfiles         = 1
)

func today() string { return time.Now().UTC().Format(time.DateOnly) }

func (s *server) showPlan(w http.ResponseWriter, r *http.Request, u user) error {
	var pro bool
	var plan string
	var used int
	err := s.db.QueryRow(r.Context(), `
		SELECT is_pro, coalesce(plan, ''), CASE WHEN usage_date = $2 THEN usage_count ELSE 0 END FROM users WHERE id = $1`,
		u.ID, today()).Scan(&pro, &plan, &used)
	if err != nil {
		return err
	}
	var limit any = freeDailyGenerations
	if pro {
		limit = nil
	}
	return writeJSON(w, 200, map[string]any{
		"isPro": pro, "isBetaTester": plan == "beta_tester", "generationsUsedToday": used, "dailyGenerationLimit": limit,
	})
}

func (s *server) isPro(ctx context.Context, uid string) (pro bool, err error) {
	err = s.db.QueryRow(ctx, `SELECT is_pro FROM users WHERE id = $1`, uid).Scan(&pro)
	return pro, err
}

func (s *server) proOnly(next userHandler) userHandler {
	return func(w http.ResponseWriter, r *http.Request, u user) error {
		pro, err := s.isPro(r.Context(), u.ID)
		if err != nil {
			return err
		}
		if !pro {
			return &httpError{402, "This feature is part of the Pro plan. Upgrade on the Pricing page to use it.", "upgrade"}
		}
		return next(w, r, u)
	}
}

// metered takes one generation before the route runs and gives it back if the route fails.
func (s *server) metered(next userHandler) userHandler {
	return func(w http.ResponseWriter, r *http.Request, u user) error {
		// A closed browser tab does not stop the work: the result still reaches the user's history.
		ctx := context.WithoutCancel(r.Context())
		day := today()
		// One statement, so simultaneous requests cannot pass the limit together.
		tag, err := s.db.Exec(ctx, `
			UPDATE users SET usage_date = $2, usage_count = CASE WHEN usage_date = $2 THEN usage_count + 1 ELSE 1 END
			WHERE id = $1 AND NOT is_pro AND (usage_date IS DISTINCT FROM $2 OR usage_count < $3)`, u.ID, day, freeDailyGenerations)
		if err != nil {
			return err
		}
		counted := tag.RowsAffected() == 1
		if !counted {
			if pro, err := s.isPro(ctx, u.ID); err != nil {
				return err
			} else if !pro {
				return &httpError{402, fmt.Sprintf("You have used your %d free AI generations for today. They reset at midnight UTC, or upgrade to Pro for unlimited use.", freeDailyGenerations), "upgrade"}
			}
		}
		done := false
		defer func() {
			if counted && !done {
				// Not if a new day has started: then there is nothing to give back.
				if _, err := s.db.Exec(ctx, `UPDATE users SET usage_count = usage_count - 1 WHERE id = $1 AND usage_date = $2 AND usage_count > 0`, u.ID, day); err != nil {
					log.Println("could not return a generation:", err)
				}
			}
		}()
		err = next(w, r.WithContext(ctx), u)
		done = err == nil
		return err
	}
}

// --- History ---

func (s *server) listHistory(w http.ResponseWriter, r *http.Request, u user) error {
	rows, err := s.db.Query(r.Context(), `
		SELECT result || jsonb_build_object('id', id, 'createdAt', created_at) FROM history
		WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200`, u.ID)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowTo[map[string]any])
	if err != nil {
		return err
	}
	return writeJSON(w, 200, items)
}

func (s *server) clearHistory(w http.ResponseWriter, r *http.Request, u user) error {
	if _, err := s.db.Exec(r.Context(), `DELETE FROM history WHERE user_id = $1`, u.ID); err != nil {
		return err
	}
	return writeJSON(w, 200, success)
}

// --- Creator profiles ---

type profile struct {
	ID              string   `json:"id,omitempty"`
	Name            string   `json:"name"`
	Tone            string   `json:"tone"`
	VoiceGuidelines string   `json:"voiceGuidelines"`
	BannedWords     []string `json:"bannedWords"`
	DefaultCTAs     []string `json:"defaultCTAs"`
	LogoURL         string   `json:"logoUrl"`
}

const profileColumns = `id, name, tone, voice_guidelines, banned_words, default_ctas, logo_url`

func (s *server) queryProfiles(ctx context.Context, where string, args ...any) ([]profile, error) {
	rows, err := s.db.Query(ctx, `SELECT `+profileColumns+` FROM profiles WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[profile])
}

// The profile the AI prompts use. Without an id it is the user's first one, as the screens promise.
func (s *server) promptProfile(ctx context.Context, uid, id string) (any, error) {
	found, err := s.queryProfiles(ctx, `user_id = $1 AND ($2 = '' OR id::text = $2) ORDER BY created_at LIMIT 1`, uid, id)
	if err != nil || len(found) == 0 {
		return struct{}{}, err
	}
	found[0].ID = ""
	return found[0], nil
}

func (s *server) listProfiles(w http.ResponseWriter, r *http.Request, u user) error {
	found, err := s.queryProfiles(r.Context(), `user_id = $1 ORDER BY created_at`, u.ID)
	if err != nil {
		return err
	}
	return writeJSON(w, 200, found)
}

func (s *server) createProfile(w http.ResponseWriter, r *http.Request, u user) error {
	p := profile{Name: "New Profile", BannedWords: []string{}, DefaultCTAs: []string{}}
	if err := readJSON(w, r, &p); err != nil {
		return err
	}
	if err := p.clean(); err != nil {
		return err
	}
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		// Locking the user stops two quick clicks from both getting the last free place.
		var pro bool
		if err := tx.QueryRow(r.Context(), `SELECT is_pro FROM users WHERE id = $1 FOR UPDATE`, u.ID).Scan(&pro); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(r.Context(), `SELECT count(*) FROM profiles WHERE user_id = $1`, u.ID).Scan(&count); err != nil {
			return err
		}
		if !pro && count >= freeProfiles {
			return &httpError{402, fmt.Sprintf("The free plan includes %d creator profile. Upgrade to Pro for more.", freeProfiles), "upgrade"}
		}
		return tx.QueryRow(r.Context(), `
			INSERT INTO profiles (user_id, name, tone, voice_guidelines, banned_words, default_ctas, logo_url)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
			u.ID, p.Name, p.Tone, p.VoiceGuidelines, p.BannedWords, p.DefaultCTAs, p.LogoURL).Scan(&p.ID)
	})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, p)
}

// Fields that are not sent keep their value. Always under the caller's own id, so someone else's profile is not found.
func (s *server) updateProfile(w http.ResponseWriter, r *http.Request, u user) error {
	id := r.PathValue("id")
	found, err := s.queryProfiles(r.Context(), `user_id = $1 AND id::text = $2`, u.ID, id)
	if err != nil {
		return err
	}
	if len(found) == 0 {
		return fail(404, "Profile not found.")
	}
	p := found[0]
	if err := readJSON(w, r, &p); err != nil {
		return err
	}
	if err := p.clean(); err != nil {
		return err
	}
	p.ID = id // never the one from the request body
	_, err = s.db.Exec(r.Context(), `
		UPDATE profiles SET name = $3, tone = $4, voice_guidelines = $5, banned_words = $6, default_ctas = $7, logo_url = $8
		WHERE user_id = $1 AND id = $2`, u.ID, id, p.Name, p.Tone, p.VoiceGuidelines, p.BannedWords, p.DefaultCTAs, p.LogoURL)
	if err != nil {
		return err
	}
	return writeJSON(w, 200, p)
}

func (s *server) deleteProfile(w http.ResponseWriter, r *http.Request, u user) error {
	if _, err := s.db.Exec(r.Context(), `DELETE FROM profiles WHERE user_id = $1 AND id::text = $2`, u.ID, r.PathValue("id")); err != nil {
		return err
	}
	return writeJSON(w, 200, success)
}
