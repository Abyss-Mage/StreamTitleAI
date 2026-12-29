package main

import (
	"context"
	"log"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"
)

func simplify(name string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, name)
}

// Search engines always return something, so only accept a result whose name really matches.
func sameGame(found, wanted string) bool {
	a, b := simplify(found), simplify(wanted)
	return len([]rune(a)) > 2 && len([]rune(b)) > 2 && (strings.Contains(a, b) || strings.Contains(b, a))
}

// gameFacts looks up verified facts about a game or modpack: Steam, then Modrinth, then CurseForge (needs a key).
func (s *server) gameFacts(ctx context.Context, name string) object {
	for _, source := range []struct {
		name   string
		lookup func(context.Context, string) (object, error)
	}{{"Steam", s.fromSteam}, {"Modrinth", s.fromModrinth}, {"CurseForge", s.fromCurseForge}} {
		facts, err := source.lookup(ctx, name)
		if err != nil {
			log.Printf("%s lookup failed: %v", source.name, err)
		} else if facts != nil {
			facts["source"] = source.name
			return facts
		}
	}
	// Console exclusives, new and small games are in none of the three, so carry on with the name alone.
	return object{"source": "Direct Input", "name": name}
}

const lookupTimeout = 5 * time.Second

func (s *server) fromSteam(ctx context.Context, name string) (object, error) {
	var search struct {
		Items []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"items"`
	}
	err := s.getJSON(ctx, lookupTimeout, "https://store.steampowered.com/api/storesearch/", url.Values{"term": {name}, "l": {"en"}, "cc": {"us"}}, nil, &search)
	if err != nil {
		return nil, err
	}
	for _, item := range search.Items {
		if !sameGame(item.Name, name) {
			continue
		}
		id := strconv.Itoa(item.ID)
		var details map[string]struct {
			Data *struct {
				Name        string `json:"name"`
				Description string `json:"short_description"`
				Genres      []struct {
					Description string `json:"description"`
				} `json:"genres"`
				Developers []string `json:"developers"`
			} `json:"data"`
		}
		err := s.getJSON(ctx, lookupTimeout, "https://store.steampowered.com/api/appdetails", url.Values{"appids": {id}}, nil, &details)
		game := details[id].Data
		if err != nil || game == nil {
			return nil, err
		}
		genres := []string{}
		for _, genre := range game.Genres {
			genres = append(genres, genre.Description)
		}
		return object{"name": game.Name, "description": game.Description, "genres": genres, "developers": game.Developers}, nil
	}
	return nil, nil
}

func (s *server) fromModrinth(ctx context.Context, name string) (object, error) {
	var search struct {
		Hits []struct {
			Title       string   `json:"title"`
			Description string   `json:"description"`
			Categories  []string `json:"categories"`
			Versions    []string `json:"versions"`
		} `json:"hits"`
	}
	err := s.getJSON(ctx, lookupTimeout, "https://api.modrinth.com/v2/search",
		url.Values{"query": {name}, "limit": {"1"}, "facets": {`[["project_type:modpack"]]`}}, nil, &search)
	if err != nil || len(search.Hits) == 0 || !sameGame(search.Hits[0].Title, name) {
		return nil, err
	}
	pack := search.Hits[0]
	return object{"name": pack.Title, "description": pack.Description, "categories": pack.Categories, "versions": pack.Versions}, nil
}

func (s *server) fromCurseForge(ctx context.Context, name string) (object, error) {
	if s.cfg.curseForgeKey == "" {
		return nil, nil
	}
	var search struct {
		Data []struct {
			Name       string `json:"name"`
			Summary    string `json:"summary"`
			Categories []struct {
				Name string `json:"name"`
			} `json:"categories"`
		} `json:"data"`
	}
	// 432 is Minecraft, 4471 its modpacks
	err := s.getJSON(ctx, lookupTimeout, "https://api.curseforge.com/v1/mods/search",
		url.Values{"gameId": {"432"}, "classId": {"4471"}, "searchFilter": {name}, "pageSize": {"1"}}, headers{"x-api-key": s.cfg.curseForgeKey}, &search)
	if err != nil || len(search.Data) == 0 || !sameGame(search.Data[0].Name, name) {
		return nil, err
	}
	mod := search.Data[0]
	categories := []string{}
	for _, category := range mod.Categories {
		categories = append(categories, category.Name)
	}
	return object{"name": mod.Name, "description": mod.Summary, "categories": categories}, nil
}
