package main

import (
	"bytes"
	"crypto/tls"
	"fmt"
	"log"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/smtp"
	"slices"
	"strings"
	"time"
)

// Always plain text: with HTML, users could put markup and links into the mail.
type message struct{ to, replyTo, subject, text string }

func (m message) bytes(from string) []byte {
	var b bytes.Buffer
	fmt.Fprintf(&b, "From: StreamTitle.AI <%s>\r\nTo: %s\r\n", from, m.to)
	if m.replyTo != "" {
		fmt.Fprintf(&b, "Reply-To: %s\r\n", m.replyTo)
	}
	fmt.Fprintf(&b, "Subject: %s\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n",
		m.subject, time.Now().Format(time.RFC1123Z))
	body := quotedprintable.NewWriter(&b)
	body.Write([]byte(m.text))
	body.Close()
	return b.Bytes()
}

func (s *server) mailReady() bool { return s.cfg.emailUser != "" && s.cfg.emailPass != "" }

func (s *server) sendSMTP(m message) error {
	conn, err := net.DialTimeout("tcp", s.cfg.smtpHost+":587", 10*time.Second)
	if err != nil {
		return err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(20 * time.Second))
	client, err := smtp.NewClient(conn, s.cfg.smtpHost)
	if err != nil {
		return err
	}
	if err := client.StartTLS(&tls.Config{ServerName: s.cfg.smtpHost}); err != nil {
		return err
	}
	if err := client.Auth(smtp.PlainAuth("", s.cfg.emailUser, s.cfg.emailPass, s.cfg.smtpHost)); err != nil {
		return err
	}
	if err := client.Mail(s.cfg.emailUser); err != nil {
		return err
	}
	if err := client.Rcpt(m.to); err != nil {
		return err
	}
	data, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := data.Write(m.bytes(s.cfg.emailUser)); err != nil {
		return err
	}
	if err := data.Close(); err != nil {
		return err
	}
	return client.Quit()
}

// sendLater does not make the visitor wait, so the time also does not tell whether an account exists.
func (s *server) sendLater(m message) {
	if !s.mailReady() {
		// Lets the owner use a new installation before mail is set up.
		log.Printf("mail is not configured (EMAIL_USER, EMAIL_PASS). Not sent to %s:\n%s\n%s", m.to, m.subject, m.text)
		return
	}
	s.mails.Go(func() {
		if err := s.send(m); err != nil {
			log.Printf("mail %q failed: %v", m.subject, err)
		}
	})
}

func (s *server) feedback(w http.ResponseWriter, r *http.Request, u user) error {
	var in struct{ Message, Type string }
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if !slices.Contains([]string{"General", "Bug Report", "Feature Request"}, in.Type) {
		return fail(400, "Please choose a feedback type.")
	}
	if strings.TrimSpace(in.Message) == "" || tooLong(in.Message, 5000) {
		return fail(400, "Please write a message of at most 5000 characters.")
	}
	if !s.mailReady() {
		return fail(503, "Feedback is not available right now.")
	}
	err := s.send(message{to: s.cfg.feedbackTo, replyTo: u.Email, subject: "[StreamTitle Feedback] " + in.Type,
		text: fmt.Sprintf("From: %s\nType: %s\n\nMessage:\n%s\n", u.Email, in.Type, in.Message)})
	if err != nil {
		log.Println("feedback mail failed:", err)
		return fail(502, "Failed to send feedback. Please try again later.")
	}
	return writeJSON(w, 200, success)
}
