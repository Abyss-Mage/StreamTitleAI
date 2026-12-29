'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import Dialog from './ui/Dialog';
import Notice from './ui/Notice';

export default function FeedbackModal({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState('');
  const [type, setType] = useState('General');
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'success'>('idle');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('sending');
    setError('');
    try {
      await api.post('/feedback', { message, type });
      setStatus('success');
    } catch (err) {
      setError(errorMessage(err, 'Your message was not sent. Please try again.'));
      setStatus('idle');
    }
  };

  return (
    <Dialog title="Send feedback" onClose={onClose}>
      {status === 'success' ? (
        <div className="space-y-5">
          <Notice ok>Your feedback was sent. Thank you.</Notice>
          <button type="button" onClick={onClose} className="btn">Done</button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="feedback-type" className="label">About</label>
            <select id="feedback-type" value={type} onChange={(e) => setType(e.target.value)} className="field">
              <option>General</option>
              <option>Bug Report</option>
              <option>Feature Request</option>
            </select>
          </div>
          <div>
            <label htmlFor="feedback-message" className="label">Message</label>
            <textarea id="feedback-message" autoFocus required maxLength={5000} rows={5} value={message} onChange={(e) => setMessage(e.target.value)} className="field" />
          </div>
          {error && <Notice>{error}</Notice>}
          <button type="submit" disabled={status === 'sending'} className="btn btn-main w-full">{status === 'sending' ? 'Sending' : 'Send feedback'}</button>
        </form>
      )}
    </Dialog>
  );
}
