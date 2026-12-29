package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// An answer from an outside service other than 2xx.
type apiError struct {
	status int
	body   string
}

func (e *apiError) Error() string { return fmt.Sprintf("status %d: %.300s", e.status, e.body) }

type headers map[string]string

func bearer(token string) headers { return headers{"Authorization": "Bearer " + token} }

func (s *server) getJSON(ctx context.Context, timeout time.Duration, address string, query url.Values, h headers, into any) error {
	if len(query) > 0 {
		address += "?" + query.Encode()
	}
	return s.call(ctx, timeout, "GET", address, nil, h, into)
}

func (s *server) postForm(ctx context.Context, timeout time.Duration, address string, form url.Values, h headers, into any) error {
	all := headers{"Content-Type": "application/x-www-form-urlencoded"}
	for name, value := range h {
		all[name] = value
	}
	return s.call(ctx, timeout, "POST", address, strings.NewReader(form.Encode()), all, into)
}

func (s *server) call(ctx context.Context, timeout time.Duration, method, address string, body io.Reader, h headers, into any) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, method, address, body)
	if err != nil {
		return err
	}
	for name, value := range h {
		request.Header.Set(name, value)
	}
	response, err := s.http.Do(request)
	if err != nil {
		// Without the address: its query can hold what a user typed.
		if wrapped, ok := err.(*url.Error); ok {
			err = wrapped.Err
		}
		return fmt.Errorf("%s: %w", request.URL.Host, err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(io.LimitReader(response.Body, 10<<20))
	if err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return &apiError{response.StatusCode, string(data)}
	}
	if into == nil {
		return nil
	}
	return json.Unmarshal(data, into)
}
