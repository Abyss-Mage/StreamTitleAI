package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

type aiModel struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// The first one is the default. Free models come and go: AI_MODELS replaces this list without a new build.
const defaultModels = "google/gemma-4-31b-it:free=Gemma 4 31B (Free)," +
	"~z-ai/glm-latest:free=GLM Latest (Free)," +
	"nvidia/nemotron-3.5-lightning:free=Nemotron 3.5 Lightning (Free)," +
	"prime-intellect/intellect-4:free=INTELLECT-4 (Free)"

func parseModels(list string) ([]aiModel, error) {
	if list == "" {
		list = defaultModels
	}
	var models []aiModel
	for entry := range strings.SplitSeq(list, ",") {
		id, name, ok := strings.Cut(strings.TrimSpace(entry), "=")
		if !ok || id == "" || name == "" {
			return nil, errors.New("AI_MODELS must look like vendor/model=Shown name,vendor/other=Other name")
		}
		models = append(models, aiModel{id, name})
	}
	return models, nil
}

type chatMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type question struct {
	prompt      string
	messages    []chatMessage
	model       string
	maxTokens   int
	temperature float64
	quick       bool // one short try, for answers we can do without
}

var thoughts = regexp.MustCompile(`(?s)<think>.*?</think>`)

func (s *server) ask(ctx context.Context, q question) (string, error) {
	// The model name comes from the browser, and any other one would be billed to the owner.
	if q.model == "" {
		q.model = s.cfg.models[0].ID
	} else if !slices.ContainsFunc(s.cfg.models, func(m aiModel) bool { return m.ID == q.model }) {
		return "", fail(400, "That AI model is not available.")
	}
	if s.cfg.openRouterKey == "" {
		return "", fail(503, "AI features are not configured on this server.")
	}
	if q.maxTokens == 0 {
		q.maxTokens = 2048
	}
	if q.temperature == 0 {
		q.temperature = 0.7
	}
	body, err := json.Marshal(map[string]any{
		"model": q.model, "max_tokens": q.maxTokens, "temperature": q.temperature,
		"messages": append([]chatMessage{{"system", q.prompt + dataNote}}, q.messages...),
	})
	if err != nil {
		return "", err
	}
	h := bearer(s.cfg.openRouterKey)
	h["Content-Type"], h["HTTP-Referer"], h["X-Title"] = "application/json", s.cfg.clientURL, "StreamTitle.AI"

	var answer struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	timeout, tries := 45*time.Second, 2
	if q.quick {
		timeout, tries = 10*time.Second, 1
	}
	var refused *apiError
	for try := 1; ; try++ {
		err = s.call(ctx, timeout, "POST", "https://openrouter.ai/api/v1/chat/completions", bytes.NewReader(body), h, &answer)
		mayPass := !errors.As(err, &refused) || refused.status == 429 || refused.status >= 500
		if err == nil || try == tries || !mayPass {
			break
		}
		time.Sleep(500 * time.Millisecond)
	}
	if err != nil {
		log.Printf("OpenRouter (%s): %v", q.model, err)
		if refused != nil && refused.status == 429 {
			return "", fail(503, "This AI model is busy right now. Try again in a minute or choose another model.")
		}
		return "", fail(502, "The AI service did not answer. Please try again or choose another model.")
	}
	text := ""
	if len(answer.Choices) > 0 {
		// Reasoning models may put their thoughts in front of the answer.
		text = strings.TrimSpace(thoughts.ReplaceAllString(answer.Choices[0].Message.Content, ""))
	}
	if text == "" {
		return "", fail(502, "The AI returned an empty answer. Please try again.")
	}
	return text, nil
}

// --- Answers in JSON ---

// What each JSON prompt must return. Fields are "string", "number" or "optional".
type (
	object = map[string]any
	list   = []any
)

var (
	generateShape = object{
		"game": "string", "platformTitle": "string", "platformDescription": "string", "platformTags": list{"string"}, "discordAnnouncement": "optional",
		"thumbnail": object{"description": "string", "text_overlay": "string", "layers": list{object{"layer": "number", "type": "string", "content": "string"}}},
	}
	optimizeShape = object{"originalScore": "number", "newScore": "number", "overallSuggestion": "string",
		"newTitle": "string", "newDescription": "string", "newTags": list{"string"}}
	outliersShape = object{"ideas": list{object{"title": "string", "concept": "string", "hook": "string"}}}
	keywordsShape = object{"primaryKeyword": "string", "searchIntent": "string", "relatedKeywords": list{"string"},
		"videoIdeas": list{object{"title": "string", "keywordFocus": "string"}}}
	competitorShape = object{
		"competitorAnalysis": object{"assumedStrategy": "string", "whatWorks": "string"},
		"contentGaps":        list{object{"gap": "string", "opportunity": "string"}},
		"videoIdeas":         list{object{"title": "string", "strategy": "string"}},
	}
	dailyIdeaShape = object{"game": "string", "title": "string", "idea": "string", "difficulty": "optional"}
)

// fitShape fits an AI answer to the shape the screens expect: top-level fields must be there, details inside them
// may be missing ("optional" ones too).
func fitShape(value, shape any, depth int) (any, error) {
	required := depth < 2 && shape != any("optional")
	switch shape := shape.(type) {
	case list:
		items, ok := value.(list)
		if required && !ok {
			return nil, errors.New("missing list")
		}
		fitted := list{}
		for _, item := range items {
			one, err := fitShape(item, shape[0], depth+1)
			if err != nil {
				return nil, err
			}
			fitted = append(fitted, one)
		}
		return fitted, nil
	case object:
		fields, ok := value.(object)
		if required && !ok {
			return nil, errors.New("missing object")
		}
		fitted := object{}
		for name, inner := range shape {
			one, err := fitShape(fields[name], inner, depth+1)
			if err != nil {
				return nil, fmt.Errorf("%s: %w", name, err)
			}
			fitted[name] = one
		}
		return fitted, nil
	}
	text := ""
	switch value.(type) {
	case string, json.Number, bool:
		text = strings.ReplaceAll(fmt.Sprint(value), "\x00", "")
	}
	if text == "" && required {
		return nil, errors.New("missing field")
	}
	if shape == "number" {
		number, _ := strconv.ParseFloat(text, 64)
		return number, nil
	}
	return text, nil
}

func (s *server) askJSON(ctx context.Context, q question, shape object, input any) (object, error) {
	data, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	q.messages = []chatMessage{{"user", string(data)}}
	text, err := s.ask(ctx, q)
	if err != nil {
		return nil, err
	}
	var value any
	start, end := strings.Index(text, "{"), strings.LastIndex(text, "}")
	if start < 0 || end < start {
		err = errors.New("no JSON")
	} else {
		decoder := json.NewDecoder(strings.NewReader(text[start : end+1]))
		decoder.UseNumber()
		if err = decoder.Decode(&value); err == nil {
			value, err = fitShape(value, shape, 0)
		}
	}
	if err != nil {
		log.Println("unusable AI answer:", err)
		return nil, fail(502, "The AI returned an answer we could not read. Please try again.")
	}
	return value.(object), nil
}

// --- Routes ---

type aiRequest struct {
	Topic     string `json:"topic"`
	ProfileID string `json:"profileId"`
	Model     string `json:"model"`

	GameName          string `json:"gameName"`
	Platform          string `json:"platform"`
	Language          string `json:"language"`
	DescriptionLength string `json:"descriptionLength"`

	VideoDetails struct {
		Snippet struct {
			Title       string   `json:"title"`
			Description string   `json:"description"`
			Tags        []string `json:"tags"`
		} `json:"snippet"`
		Statistics json.RawMessage `json:"statistics"`
	} `json:"videoDetails"`

	Messages []struct {
		Role string `json:"role"`
		Text string `json:"text"`
	} `json:"messages"`
}

// topicRoute answers the three Discover tools, which differ only in prompt and shape.
func (s *server) topicRoute(prompt, inputName string, shape object) userHandler {
	return func(w http.ResponseWriter, r *http.Request, u user) error {
		var in aiRequest
		if err := readJSON(w, r, &in); err != nil {
			return err
		}
		topic := strings.TrimSpace(in.Topic)
		if topic == "" || tooLong(topic, 200) {
			return fail(400, "Please enter a topic of at most 200 characters.")
		}
		creator, err := s.promptProfile(r.Context(), u.ID, in.ProfileID)
		if err != nil {
			return err
		}
		answer, err := s.askJSON(r.Context(), question{prompt: prompt, model: in.Model}, shape, object{inputName: topic, "creatorProfile": creator})
		if err != nil {
			return err
		}
		return writeJSON(w, 200, answer)
	}
}

func (s *server) outliers(w http.ResponseWriter, r *http.Request, u user) error {
	return s.topicRoute(outliersPrompt, "topic", outliersShape)(w, r, u)
}

func (s *server) keywords(w http.ResponseWriter, r *http.Request, u user) error {
	return s.topicRoute(keywordsPrompt, "topic", keywordsShape)(w, r, u)
}

func (s *server) competitor(w http.ResponseWriter, r *http.Request, u user) error {
	return s.topicRoute(competitorPrompt, "competitorTopic", competitorShape)(w, r, u)
}

func (s *server) optimize(w http.ResponseWriter, r *http.Request, u user) error {
	var in aiRequest
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	video := in.VideoDetails.Snippet
	if video.Title == "" {
		return fail(400, "Please choose a video.")
	}
	creator, err := s.promptProfile(r.Context(), u.ID, in.ProfileID)
	if err != nil {
		return err
	}
	answer, err := s.askJSON(r.Context(), question{prompt: optimizePrompt, model: in.Model, maxTokens: 8192}, optimizeShape, object{
		"video":          object{"title": video.Title, "description": video.Description, "tags": video.Tags, "statistics": in.VideoDetails.Statistics},
		"creatorProfile": creator,
	})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, answer)
}

func (s *server) coach(w http.ResponseWriter, r *http.Request, u user) error {
	var in aiRequest
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if len(in.Messages) == 0 {
		return fail(400, "Please write a message.")
	}
	creator, err := s.promptProfile(r.Context(), u.ID, in.ProfileID)
	if err != nil {
		return err
	}
	about, err := json.Marshal(creator)
	if err != nil {
		return err
	}
	chat := []chatMessage{{"user", "creatorProfile: " + string(about)}}
	for _, m := range in.Messages[max(0, len(in.Messages)-20):] {
		role := "user"
		if m.Role == "ai" {
			role = "assistant"
		}
		chat = append(chat, chatMessage{role, m.Text})
	}
	reply, err := s.ask(r.Context(), question{prompt: coachPrompt, messages: chat, model: in.Model})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, map[string]string{"reply": reply})
}

func (s *server) generate(w http.ResponseWriter, r *http.Request, u user) error {
	var in aiRequest
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	name := strings.TrimSpace(in.GameName)
	if name == "" || tooLong(name, 200) {
		return fail(400, "Please enter a game name of at most 200 characters.")
	}
	preferences := map[string]string{}
	for _, choice := range []struct {
		name, value string
		allowed     []string
	}{
		{"platform", in.Platform, []string{"YouTube", "Twitch", "Kick"}},
		{"language", in.Language, []string{"English", "Spanish", "French", "German"}},
		{"descriptionLength", in.DescriptionLength, []string{"Medium", "Short", "Long"}},
	} {
		if choice.value == "" {
			choice.value = choice.allowed[0]
		}
		if !slices.Contains(choice.allowed, choice.value) {
			return fail(400, "Unknown "+choice.name+".")
		}
		preferences[choice.name] = choice.value
	}
	creator, err := s.promptProfile(r.Context(), u.ID, in.ProfileID)
	if err != nil {
		return err
	}

	// Turning "GTA" into the full name is a nicety, so any failure falls back to what the user typed.
	official := name
	expanded, err := s.ask(r.Context(), question{prompt: expandPrompt, messages: []chatMessage{{"user", name}}, model: in.Model, maxTokens: 100, quick: true})
	var known *httpError
	if errors.As(err, &known) && known.status == 400 {
		return err // unknown model
	}
	if err == nil && len(expanded) < 50 && !strings.Contains(expanded, "\n") {
		official = expanded
	}

	result, err := s.askJSON(r.Context(), question{prompt: generatePrompt, model: in.Model, maxTokens: 8192, temperature: 0.8}, generateShape,
		object{"facts": s.gameFacts(r.Context(), official), "preferences": preferences, "creatorProfile": creator})
	if err != nil {
		return err
	}
	preferences["originalQuery"] = in.GameName
	result["preferences"] = preferences

	// The user waited for this result, so a problem with the history does not withhold it.
	_, err = s.db.Exec(r.Context(), `INSERT INTO history (user_id, result) VALUES ($1, $2)`, u.ID, result)
	if err != nil {
		log.Println("could not save to history:", err)
	}
	result["saved"] = err == nil
	return writeJSON(w, 200, result)
}

// One idea per day for everybody, stored after the first request.
type dailyIdea struct {
	sync.Mutex // requests that arrive together wait for the same answer
	failedAt   time.Time
	failure    error
}

func (s *server) getDailyIdea(w http.ResponseWriter, r *http.Request, u user) error {
	ctx := context.WithoutCancel(r.Context())
	day := today()
	stored := func() (idea object, err error) {
		err = s.db.QueryRow(ctx, `SELECT idea FROM daily_ideas WHERE day = $1`, day).Scan(&idea)
		return idea, err
	}
	idea, err := stored()
	if errors.Is(err, pgx.ErrNoRows) {
		s.daily.Lock()
		defer s.daily.Unlock()
		if idea, err = stored(); errors.Is(err, pgx.ErrNoRows) {
			if time.Since(s.daily.failedAt) < time.Minute {
				return s.daily.failure // do not let every waiting visitor try again in turn
			}
			idea, err = s.askJSON(ctx, question{prompt: dailyIdeaPrompt}, dailyIdeaShape, object{"request": "Generate today's trend.", "date": day})
			if err != nil {
				s.daily.failedAt, s.daily.failure = time.Now(), err
				return err
			}
			_, err = s.db.Exec(ctx, `INSERT INTO daily_ideas (day, idea) VALUES ($1, $2) ON CONFLICT DO NOTHING`, day, idea)
		}
	}
	if err != nil {
		return err
	}
	return writeJSON(w, 200, idea)
}
