package main

import (
	"crypto/sha256"
	"encoding/base64"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"regexp"
	"strings"
)

var inlineScript = regexp.MustCompile(`(?s)<script([^>]*)>(.*?)</script>`)

// The browser runs only our own script files and the inline scripts that were in the page when it was built.
func pagePolicy(html []byte) string {
	scripts := "'self'"
	for _, match := range inlineScript.FindAllSubmatch(html, -1) {
		if !strings.Contains(string(match[1]), "src=") {
			sum := sha256.Sum256(match[2])
			scripts += " 'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
		}
	}
	return "default-src 'self'; script-src " + scripts + "; style-src 'self' 'unsafe-inline'; " +
		// Channel pictures and video thumbnails
		"img-src 'self' data: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com https://static-cdn.jtvnw.net; " +
		"object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
}

// Serves the files that "npm run build" wrote: /home is home.html.
func (s *server) website() (http.Handler, error) {
	files := os.DirFS(s.cfg.webDir)
	policies := map[string]string{}
	err := fs.WalkDir(files, ".", func(name string, entry fs.DirEntry, err error) error {
		if err != nil || !strings.HasSuffix(name, ".html") {
			return err
		}
		html, err := fs.ReadFile(files, name)
		policies[name] = pagePolicy(html)
		return err
	})
	if err != nil {
		log.Printf("no website in %s, serving only the API", s.cfg.webDir)
	}

	isFile := func(name string) bool {
		info, err := fs.Stat(files, name) // refuses names that leave the folder
		return err == nil && info.Mode().IsRegular()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			http.Redirect(w, r, "/home", http.StatusFound)
			return
		}
		status := 200
		if !isFile(name) {
			name += ".html"
		}
		if !isFile(name) {
			name, status = "404.html", 404
		}
		if policy, ok := policies[name]; ok {
			w.Header().Set("Content-Security-Policy", policy)
		}
		if strings.HasPrefix(name, "_next/static/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable") // names change with the content
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if status == 404 {
			page, err := fs.ReadFile(files, name)
			if err != nil {
				http.Error(w, "Not found", 404)
				return
			}
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.WriteHeader(404)
			w.Write(page)
			return
		}
		http.ServeFileFS(w, r, files, name)
	}), nil
}
