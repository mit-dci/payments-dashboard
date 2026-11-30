'use client';

import { useState } from 'react';

export default function CorridorSuggestionBox() {
  const [value, setValue] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    console.log('Corridor suggestion:', value.trim());
    setSubmitted(true);
    setValue('');
  };

  return (
    <div className="border border-dashed border-slate-700 rounded p-3">
      <div className="text-[10px] font-semibold tracking-widest text-slate-500 uppercase mb-2">
        Suggest a Corridor
      </div>

      {submitted ? (
        <div className="text-[11px] text-teal-400">
          Thanks! We&apos;ll add it soon.{' '}
          <button
            onClick={() => setSubmitted(false)}
            className="text-slate-500 hover:text-slate-300 underline underline-offset-2 transition-colors"
          >
            Submit another
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-2">
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. US → Nigeria"
            className="w-full bg-[var(--border-52)] border border-slate-700 rounded px-3 py-1.5 text-[11px] text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-teal-700 transition-colors"
          />
          <button
            type="submit"
            disabled={!value.trim()}
            className="w-full flex items-center justify-center gap-1.5 bg-slate-800 border border-slate-700 text-slate-300 text-[11px] py-1.5 rounded hover:bg-slate-700 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Submit request
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
            </svg>
          </button>
        </form>
      )}
    </div>
  );
}
