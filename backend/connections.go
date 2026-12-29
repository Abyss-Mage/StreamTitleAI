package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const platformTimeout = 15 * time.Second

type oauthTokens struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
}

type connection struct {
	uid, provider, channelID, channelName string
	oauthTokens
}

func providerName(r *http.Request) (string, error) {
	provider := r.PathValue("provider")
	if provider != "youtube" && provider != "twitch" {
		return "", fail(404, "Unknown platform.")
	}
	return provider, nil
}

// --- Storing connections ---

func (s *server) saveConnection(ctx context.Context, c connection) error {
	owner := c.uid + "/" + c.provider
	_, err := s.db.Exec(ctx, `
		INSERT INTO connections (user_id, provider, channel_id, channel_name, access_token, refresh_token) VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (user_id, provider) DO UPDATE SET channel_id = excluded.channel_id, channel_name = excluded.channel_name,
			access_token = excluded.access_token, refresh_token = excluded.refresh_token`,
		c.uid, c.provider, c.channelID, c.channelName, s.encrypt(c.AccessToken, owner), s.encrypt(c.RefreshToken, owner))
	return err
}

func (s *server) loadConnection(ctx context.Context, uid, provider, name string) (connection, error) {
	c := connection{uid: uid, provider: provider}
	err := s.db.QueryRow(ctx, `SELECT channel_id, access_token, refresh_token FROM connections WHERE user_id = $1 AND provider = $2`, uid, provider).
		Scan(&c.channelID, &c.AccessToken, &c.RefreshToken)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, &httpError{404, name + " is not connected.", "not_connected"}
	}
	if err != nil {
		return c, err
	}
	return c, s.openTokens(&c, name)
}

func (s *server) openTokens(c *connection, name string) (err error) {
	owner := c.uid + "/" + c.provider
	if c.AccessToken, err = s.decrypt(c.AccessToken, owner); err == nil {
		c.RefreshToken, err = s.decrypt(c.RefreshToken, owner)
	}
	if err != nil {
		return expired(name)
	}
	return nil
}

func expired(name string) error {
	return &httpError{409, "Your " + name + " connection has expired. Please connect it again in Settings.", "reconnect"}
}

func (s *server) listConnections(w http.ResponseWriter, r *http.Request, u user) error {
	type status struct {
		Connected   bool    `json:"connected"`
		ChannelName *string `json:"channelName"`
	}
	all := map[string]status{"youtube": {}, "twitch": {}}
	rows, err := s.db.Query(r.Context(), `SELECT provider, channel_name FROM connections WHERE user_id = $1`, u.ID)
	if err != nil {
		return err
	}
	var provider, channel string
	_, err = pgx.ForEachRow(rows, []any{&provider, &channel}, func() error {
		name := channel
		all[provider] = status{true, &name}
		return nil
	})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, all)
}

// --- Connecting ---

func (s *server) platformRedirect() string { return s.cfg.clientURL + "/settings" }

// connectStart returns the address of the Google or Twitch consent page.
func (s *server) connectStart(w http.ResponseWriter, r *http.Request, u user) error {
	provider, err := providerName(r)
	if err != nil {
		return err
	}
	query := url.Values{"redirect_uri": {s.platformRedirect()}, "response_type": {"code"}, "state": {s.createState(provider, u.ID, time.Now().Add(10*time.Minute))}}
	address := "https://id.twitch.tv/oauth2/authorize?"
	if provider == "youtube" {
		if s.cfg.googleID == "" || s.cfg.googleSecret == "" {
			return fail(503, "YouTube is not configured on this server.")
		}
		address = "https://accounts.google.com/o/oauth2/v2/auth?"
		query.Set("client_id", s.cfg.googleID)
		query.Set("scope", "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly")
		// Without "consent" Google sends the refresh token only the first time, and reconnecting fails.
		query.Set("access_type", "offline")
		query.Set("prompt", "consent select_account")
	} else {
		if s.cfg.twitchID == "" || s.cfg.twitchSecret == "" {
			return fail(503, "Twitch is not configured on this server.")
		}
		query.Set("client_id", s.cfg.twitchID)
		query.Set("scope", "")            // everything we show is public
		query.Set("force_verify", "true") // lets the user pick another account after disconnecting
	}
	return writeJSON(w, 200, map[string]string{"url": address + query.Encode()})
}

func (s *server) connectFinish(w http.ResponseWriter, r *http.Request, u user) error {
	provider, err := providerName(r)
	if err != nil {
		return err
	}
	var in struct{ Code, State string }
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if in.Code == "" {
		return fail(400, "No authorization code provided.")
	}
	if err := s.checkState(in.State, provider, u.ID); err != nil {
		return err
	}
	c := connection{uid: u.ID, provider: provider}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {in.Code}, "redirect_uri": {s.platformRedirect()}}
	if provider == "youtube" {
		err = s.connectYouTube(r.Context(), &c, form)
	} else {
		err = s.connectTwitch(r.Context(), &c, form)
	}
	if err != nil {
		return err
	}
	if err := s.saveConnection(r.Context(), c); err != nil {
		return err
	}
	return writeJSON(w, 200, map[string]any{"success": true, "channelName": c.channelName})
}

func (s *server) connectYouTube(ctx context.Context, c *connection, form url.Values) (err error) {
	var channels youtubeChannels
	if c.oauthTokens, err = s.googleTokens(ctx, form); err == nil {
		err = s.getJSON(ctx, platformTimeout, youtubeAPI+"channels", url.Values{"part": {"snippet"}, "mine": {"true"}}, bearer(c.AccessToken), &channels)
	}
	if err != nil {
		log.Println("connecting YouTube failed:", err)
		return fail(502, "Google did not accept the connection. Please try again and allow all requested access.")
	}
	if c.RefreshToken == "" {
		return fail(400, "Google did not grant offline access. Please try connecting again.")
	}
	if len(channels.Items) == 0 {
		return fail(400, errNoChannel.message)
	}
	c.channelID, c.channelName = channels.Items[0].ID, channels.Items[0].Snippet.Title
	return nil
}

func (s *server) connectTwitch(ctx context.Context, c *connection, form url.Values) (err error) {
	var users twitchUsers
	if c.oauthTokens, err = s.twitchTokens(ctx, form); err == nil {
		err = s.getJSON(ctx, platformTimeout, twitchAPI+"users", nil, s.twitchHeaders(c.AccessToken), &users)
	}
	if err == nil && len(users.Data) == 0 {
		err = errors.New("no user in the answer")
	}
	if err != nil {
		log.Println("connecting Twitch failed:", err)
		return fail(502, "Twitch did not accept the connection. Please try again.")
	}
	c.channelID, c.channelName = users.Data[0].ID, users.Data[0].DisplayName
	return nil
}

func (s *server) disconnect(w http.ResponseWriter, r *http.Request, u user) error {
	provider, err := providerName(r)
	if err != nil {
		return err
	}
	c := connection{uid: u.ID, provider: provider}
	err = s.db.QueryRow(r.Context(), `DELETE FROM connections WHERE user_id = $1 AND provider = $2 RETURNING access_token, refresh_token`, u.ID, provider).
		Scan(&c.AccessToken, &c.RefreshToken)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err == nil {
		// Our copy is gone either way; this also withdraws the permission at Google or Twitch.
		if err = s.openTokens(&c, provider); err == nil {
			if provider == "youtube" {
				err = s.postForm(r.Context(), platformTimeout, "https://oauth2.googleapis.com/revoke", url.Values{"token": {c.RefreshToken}}, nil, nil)
			} else {
				err = s.postForm(r.Context(), platformTimeout, "https://id.twitch.tv/oauth2/revoke", url.Values{"client_id": {s.cfg.twitchID}, "token": {c.AccessToken}}, nil, nil)
			}
		}
		if err != nil {
			log.Printf("could not revoke %s access: %v", provider, err)
		}
	}
	return writeJSON(w, 200, success)
}

// --- YouTube ---

const youtubeAPI = "https://www.googleapis.com/youtube/v3/"

var errNoChannel = &httpError{status: 404, message: "This Google account has no YouTube channel."}

type youtubeChannels struct {
	Items []struct {
		ID      string `json:"id"`
		Snippet struct {
			Title      string `json:"title"`
			Thumbnails map[string]struct {
				URL string `json:"url"`
			} `json:"thumbnails"`
		} `json:"snippet"`
		Statistics struct {
			SubscriberCount string `json:"subscriberCount"`
		} `json:"statistics"`
		ContentDetails struct {
			RelatedPlaylists struct {
				Uploads string `json:"uploads"`
			} `json:"relatedPlaylists"`
		} `json:"contentDetails"`
	} `json:"items"`
}

// The secret goes in the body: query strings end up in logs.
func (s *server) googleTokens(ctx context.Context, form url.Values) (tokens oauthTokens, err error) {
	form.Set("client_id", s.cfg.googleID)
	form.Set("client_secret", s.cfg.googleSecret)
	err = s.postForm(ctx, platformTimeout, "https://oauth2.googleapis.com/token", form, nil, &tokens)
	if err == nil && tokens.AccessToken == "" {
		err = errors.New("Google sent no access token")
	}
	return tokens, err
}

// youtubeRoute runs a route with a fresh access token and turns YouTube's failures into a clean answer.
func (s *server) youtubeRoute(w http.ResponseWriter, r *http.Request, u user, run func(access headers) (any, error)) error {
	c, err := s.loadConnection(r.Context(), u.ID, "youtube", "YouTube")
	if err != nil {
		return err
	}
	tokens, err := s.googleTokens(r.Context(), url.Values{"grant_type": {"refresh_token"}, "refresh_token": {c.RefreshToken}})
	var refused *apiError
	// Google's answer when the user removed our access, changed their password, or the token got too old
	if errors.As(err, &refused) && strings.Contains(refused.body, "invalid_grant") {
		return expired("YouTube")
	}
	var answer any
	if err == nil {
		answer, err = run(bearer(tokens.AccessToken))
	}
	var known *httpError
	if err != nil && !errors.As(err, &known) {
		log.Printf("%s failed: %v", r.URL.Path, err)
		return fail(502, "YouTube did not answer. Please try again later.")
	}
	if err != nil {
		return err
	}
	return writeJSON(w, 200, answer)
}

// report returns the rows of a YouTube Analytics report. A new channel has none.
func (s *server) report(ctx context.Context, access headers, days int, metrics, dimension string) ([][]any, error) {
	day := func(ago int) string { return time.Now().UTC().AddDate(0, 0, -ago).Format(time.DateOnly) }
	query := url.Values{"ids": {"channel==MINE"}, "startDate": {day(days)}, "endDate": {day(0)}, "metrics": {metrics}}
	if dimension != "" {
		query.Set("dimensions", dimension)
		query.Set("sort", dimension)
	}
	var answer struct {
		Rows [][]any `json:"rows"`
	}
	err := s.getJSON(ctx, platformTimeout, "https://youtubeanalytics.googleapis.com/v2/reports", query, access, &answer)
	return answer.Rows, err
}

// cell reads a number from a report; missing ones count as 0.
func cell(row []any, i int) float64 {
	if i >= len(row) {
		return 0
	}
	number, _ := row[i].(float64)
	return number
}

func (s *server) youtubeAnalytics(w http.ResponseWriter, r *http.Request, u user) error {
	return s.youtubeRoute(w, r, u, func(access headers) (any, error) {
		var channels youtubeChannels
		if err := s.getJSON(r.Context(), platformTimeout, youtubeAPI+"channels", url.Values{"part": {"snippet,statistics"}, "mine": {"true"}}, access, &channels); err != nil {
			return nil, err
		}
		if len(channels.Items) == 0 {
			return nil, errNoChannel
		}
		channel := channels.Items[0]
		month, err := s.report(r.Context(), access, 30, "views,subscribersGained,subscribersLost,estimatedMinutesWatched,averageViewDuration,likes,comments", "")
		if err != nil {
			return nil, err
		}
		// YouTube's monetization threshold counts the last 12 months
		year, err := s.report(r.Context(), access, 365, "estimatedMinutesWatched", "")
		if err != nil {
			return nil, err
		}
		first := func(rows [][]any) []any {
			if len(rows) == 0 {
				return nil
			}
			return rows[0]
		}
		row := first(month)
		subscribers, _ := strconv.Atoi(channel.Statistics.SubscriberCount)
		return object{
			"platform": "youtube", "channelTitle": channel.Snippet.Title, "thumbnail": channel.Snippet.Thumbnails["default"].URL,
			"stats": object{
				"views": cell(row, 0), "subsGained": cell(row, 1), "subsLost": cell(row, 2), "netSubs": cell(row, 1) - cell(row, 2),
				"watchTimeHours": math.Round(cell(row, 3) / 60), "avgViewDuration": math.Round(cell(row, 4)), // seconds
				"likes": cell(row, 5), "comments": cell(row, 6), "totalSubscribers": subscribers,
				"watchHours12Months": math.Round(cell(first(year), 0) / 60),
			},
		}, nil
	})
}

func (s *server) youtubeGrowth(w http.ResponseWriter, r *http.Request, u user) error {
	return s.youtubeRoute(w, r, u, func(access headers) (any, error) {
		rows, err := s.report(r.Context(), access, 30, "subscribersGained,subscribersLost", "day")
		growth := []object{}
		for _, row := range rows {
			if len(row) == 0 {
				continue
			}
			day, _ := row[0].(string)
			_, short, _ := strings.Cut(day, "-") // "MM-DD" for the chart
			growth = append(growth, object{"day": short, "Gained": cell(row, 1), "Lost": cell(row, 2), "Net": cell(row, 1) - cell(row, 2)})
		}
		return object{"success": true, "growthData": growth}, err
	})
}

// youtubeVideos returns the 25 newest uploads.
func (s *server) youtubeVideos(w http.ResponseWriter, r *http.Request, u user) error {
	return s.youtubeRoute(w, r, u, func(access headers) (any, error) {
		get := func(what string, query url.Values, into any) error {
			return s.getJSON(r.Context(), platformTimeout, youtubeAPI+what, query, access, into)
		}
		var channels youtubeChannels
		if err := get("channels", url.Values{"part": {"contentDetails"}, "mine": {"true"}}, &channels); err != nil {
			return nil, err
		}
		if len(channels.Items) == 0 {
			return nil, errNoChannel
		}
		var uploads struct {
			Items []struct {
				ContentDetails struct {
					VideoID string `json:"videoId"`
				} `json:"contentDetails"`
			} `json:"items"`
		}
		err := get("playlistItems", url.Values{"part": {"contentDetails"}, "maxResults": {"25"},
			"playlistId": {channels.Items[0].ContentDetails.RelatedPlaylists.Uploads}}, &uploads)
		var refused *apiError
		if err != nil && !(errors.As(err, &refused) && refused.status == 404) { // a channel without uploads has no such playlist
			return nil, err
		}
		videos := struct {
			Items []json.RawMessage `json:"items"`
		}{Items: []json.RawMessage{}}
		ids := []string{}
		for _, item := range uploads.Items {
			ids = append(ids, item.ContentDetails.VideoID)
		}
		if len(ids) > 0 {
			err = get("videos", url.Values{"part": {"snippet,statistics,status"}, "id": {strings.Join(ids, ",")}}, &videos)
			if err != nil {
				return nil, err
			}
		}
		return object{"success": true, "videos": videos.Items}, nil
	})
}

// --- Twitch ---

const twitchAPI = "https://api.twitch.tv/helix/"

type twitchUsers struct {
	Data []struct {
		ID              string `json:"id"`
		DisplayName     string `json:"display_name"`
		ProfileImageURL string `json:"profile_image_url"`
		BroadcasterType string `json:"broadcaster_type"`
	} `json:"data"`
}

func (s *server) twitchHeaders(access string) headers {
	h := bearer(access)
	h["Client-Id"] = s.cfg.twitchID
	return h
}

func (s *server) twitchTokens(ctx context.Context, form url.Values) (tokens oauthTokens, err error) {
	form.Set("client_id", s.cfg.twitchID)
	form.Set("client_secret", s.cfg.twitchSecret)
	err = s.postForm(ctx, platformTimeout, "https://id.twitch.tv/oauth2/token", form, nil, &tokens)
	if err == nil && (tokens.AccessToken == "" || tokens.RefreshToken == "") {
		err = errors.New("Twitch sent no tokens")
	}
	return tokens, err
}

// refreshTwitch stores new tokens. It only updates, so it cannot bring back a connection the user has just removed.
func (s *server) refreshTwitch(ctx context.Context, c *connection) error {
	tokens, err := s.twitchTokens(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {c.RefreshToken}})
	var refused *apiError
	if errors.As(err, &refused) && (refused.status == 400 || refused.status == 401) {
		return expired("Twitch")
	}
	if err != nil {
		return err
	}
	c.oauthTokens = tokens
	owner := c.uid + "/" + c.provider
	_, err = s.db.Exec(ctx, `UPDATE connections SET access_token = $3, refresh_token = $4 WHERE user_id = $1 AND provider = $2`,
		c.uid, c.provider, s.encrypt(tokens.AccessToken, owner), s.encrypt(tokens.RefreshToken, owner))
	return err
}

func (s *server) twitchAnalytics(w http.ResponseWriter, r *http.Request, u user) error {
	c, err := s.loadConnection(r.Context(), u.ID, "twitch", "Twitch")
	if err != nil {
		return err
	}
	refreshed := false
	get := func(what string, query url.Values, into any) error {
		err := s.getJSON(r.Context(), platformTimeout, twitchAPI+what, query, s.twitchHeaders(c.AccessToken), into)
		var refused *apiError
		if refreshed || !errors.As(err, &refused) || refused.status != 401 {
			return err
		}
		// Twitch access tokens last about four hours.
		refreshed = true
		if err := s.refreshTwitch(r.Context(), &c); err != nil {
			return err
		}
		return s.getJSON(r.Context(), platformTimeout, twitchAPI+what, query, s.twitchHeaders(c.AccessToken), into)
	}
	var users twitchUsers
	var followers struct {
		Total int `json:"total"`
	}
	var streams struct {
		Data []struct {
			ViewerCount int `json:"viewer_count"`
		} `json:"data"`
	}
	err = get("users", url.Values{"id": {c.channelID}}, &users)
	if err == nil {
		err = get("channels/followers", url.Values{"broadcaster_id": {c.channelID}, "first": {"1"}}, &followers)
	}
	if err == nil {
		err = get("streams", url.Values{"user_id": {c.channelID}}, &streams)
	}
	var known *httpError
	if errors.As(err, &known) {
		return err
	}
	if err != nil {
		log.Println("Twitch analytics failed:", err)
		return fail(502, "Twitch did not answer. Please try again later.")
	}
	if len(users.Data) == 0 {
		return fail(404, "Twitch channel not found.")
	}
	channel, viewers := users.Data[0], 0
	if len(streams.Data) > 0 {
		viewers = streams.Data[0].ViewerCount
	}
	if channel.BroadcasterType == "" {
		channel.BroadcasterType = "Streamer"
	}
	return writeJSON(w, 200, object{
		"platform": "twitch", "channelTitle": channel.DisplayName, "thumbnail": channel.ProfileImageURL,
		"stats": object{"followers": followers.Total, "isLive": len(streams.Data) > 0, "currentViewers": viewers, "broadcasterType": channel.BroadcasterType},
	})
}
