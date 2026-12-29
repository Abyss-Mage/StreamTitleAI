package main

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// tooLong also refuses the zero character, which PostgreSQL cannot store.
func tooLong(text string, max int) bool {
	return utf8.RuneCountInString(text) > max || strings.ContainsRune(text, 0)
}

func (p *profile) clean() error {
	for _, field := range []struct {
		name string
		text *string
		max  int
	}{{"name", &p.Name, 100}, {"tone", &p.Tone, 500}, {"voiceGuidelines", &p.VoiceGuidelines, 5000}, {"logoUrl", &p.LogoURL, 2000}} {
		if tooLong(*field.text, field.max) {
			return fail(400, fmt.Sprintf("%q must be text of at most %d characters.", field.name, field.max))
		}
		*field.text = strings.TrimSpace(*field.text)
	}
	if p.Name == "" {
		return fail(400, "The profile needs a name.")
	}
	if logo := strings.ToLower(p.LogoURL); logo != "" && !strings.HasPrefix(logo, "https://") && !strings.HasPrefix(logo, "http://") {
		return fail(400, "The logo address must start with http:// or https://.")
	}
	for _, field := range []struct {
		name string
		list *[]string
	}{{"bannedWords", &p.BannedWords}, {"defaultCTAs", &p.DefaultCTAs}} {
		clean := []string{}
		for _, line := range *field.list {
			if tooLong(line, 500) || len(*field.list) > 100 {
				return fail(400, fmt.Sprintf("%q must be a list of at most 100 short lines.", field.name))
			}
			if line = strings.TrimSpace(line); line != "" {
				clean = append(clean, line)
			}
		}
		*field.list = clean
	}
	return nil
}
