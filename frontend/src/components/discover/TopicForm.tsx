'use client';

import { useId, type ReactNode } from 'react';

interface TopicFormProps {
  label: string;
  intro: string;
  placeholder: string;
  action: string;
  busy: string;
  topic: string;
  setTopic: (topic: string) => void;
  isLoading: boolean;
  onSubmit: (e: React.FormEvent) => void;
  children?: ReactNode; // more fields
}

export default function TopicForm({ label, intro, placeholder, action, busy, topic, setTopic, isLoading, onSubmit, children }: TopicFormProps) {
  const id = useId();
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <p className="max-w-[62ch] text-ink-soft">{intro}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="label">{label}</label>
          <input id={id} type="text" required maxLength={200} value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={placeholder} className="field" />
        </div>
        {children}
        <button type="submit" disabled={isLoading} className="btn btn-main">{isLoading ? busy : action}</button>
      </div>
    </form>
  );
}
